import { fold } from "../case";
import type { Matcher, Step } from "../compiled";
import {
  matchAt,
  matchAtCursor,
  searchPattern,
  type Match,
  type MatchContext,
} from "../matchers";
import { foldedOf, wordStartsOf } from "../matchers/context";
import { PatternTooSlow } from "../matchers/regex";
import { matchWordCount } from "../matchers/words";
import { charBefore, isGapChar, skipGap, words } from "../message";
import type { Value } from "../value";
import { evaluate } from "./expressions";

// SPEC.md sections 10 and 11.

export type State = { cursor: number; vars: Map<string, Value> };

// Where a step failed: its line, what it expected, and how far into the
// message the cursor had got.
export type StepFailure = { line: number; expected: string; at: number };

const FOUND_WORDS = 5;

export function describeMatcher(matcher: Matcher): string {
  if ("words" in matcher)
    return `${matcher.fuzzy ? "~" : ""}"${matcher.words.join(" ")}"`;
  if ("word" in matcher) {
    const { min, max } = matcher.word;
    if (min === 1 && max === 1) return "a word";
    return min === max ? `${min} words` : `${min} to ${max} words`;
  }
  if ("pattern" in matcher)
    return `/${matcher.pattern.source}/${matcher.pattern.flags}`;
  if ("end" in matcher) return "the end of the message";
  return Object.keys(matcher)[0];
}

export function describeAll(matchers: Matcher[]): string {
  return matchers.map(describeMatcher).join(" or ");
}

// Up to the next five words at the cursor, as they appear.
export function foundAt(text: string, cursor: number): string {
  const rest = text.slice(skipGap(text, cursor));
  return rest.split(" ").slice(0, FOUND_WORDS).join(" ");
}

// The position from which only gap characters remain.
function trailingGap(text: string, from: number): number {
  let end = text.length;
  for (let char = charBefore(text, end); end > from && isGapChar(char);) {
    end -= char.length;
    char = charBefore(text, end);
  }
  return end;
}

// What a signed amount can start with, just before a word start. "+" isn't
// punctuation, so "+5" is a word of its own.
const SIGNS = ["-", "("];

function signedOf(matcher: Matcher): boolean {
  if ("number" in matcher) return matcher.number.signed === true;
  if ("money" in matcher) return matcher.money.signed === true;
  return false;
}

// The earliest place at or after `from` where one of the matchers matches:
// a word start, or any position for patterns. Earliest wins; at the same
// place, the one listed first.
export function search(
  ctx: MatchContext,
  matchers: Matcher[],
  from: number,
  limit = Infinity,
): Match | null {
  let best: Match | null = null;
  const better = (match: Match | null) =>
    match !== null &&
    match.start < limit &&
    (best === null || match.start < best.start);

  for (const matcher of matchers) {
    if ("pattern" in matcher) {
      const match = searchPattern(ctx, from, matcher.pattern);
      if (better(match)) best = match;
      continue;
    }
    if ("end" in matcher) {
      const start = trailingGap(ctx.text, from);
      const match = { start, end: ctx.text.length, value: null };
      if (better(match)) best = match;
      continue;
    }
    // Exact words that aren't in the message at all match nowhere.
    if (
      "words" in matcher &&
      !matcher.fuzzy &&
      !foldedOf(ctx).includes(fold(matcher.words[0]))
    ) {
      continue;
    }
    const signed = signedOf(matcher);
    for (const pos of wordStartsOf(ctx)) {
      if (pos < from) continue;
      // A sign one character back can still start before the best match.
      if (pos >= (best?.start ?? Infinity) + (signed ? 1 : 0)) break;
      const before = pos - 1;
      const match =
        (signed && before >= from && SIGNS.includes(ctx.text[before])
          ? matchAt(matcher, ctx, before)
          : null) ?? matchAt(matcher, ctx, pos);
      if (better(match)) {
        best = match;
        break;
      }
    }
  }
  return best;
}

// The end of the Nth word that starts at or after `from`.
function wordsLimit(text: string, from: number, count: number): number {
  const after = words(text).filter((word) => word.start >= from);
  return after.length >= count ? after[count - 1].end : text.length;
}

function first(
  ctx: MatchContext,
  matchers: Matcher[],
  cursor: number,
): Match | null {
  for (const matcher of matchers) {
    const match = matchAtCursor(matcher, ctx, cursor);
    if (match) return match;
  }
  return null;
}

function set(state: State, name: string, value: Value | null): void {
  if (value === null) state.vars.delete(name);
  else state.vars.set(name, value);
}

function copy(state: State): State {
  return { cursor: state.cursor, vars: new Map(state.vars) };
}

function restore(state: State, saved: State): void {
  state.cursor = saved.cursor;
  state.vars = saved.vars;
}

export class StepRunner {
  constructor(
    readonly ctx: MatchContext,
    readonly defines: Record<string, Step[]>,
  ) {}

  // Runs steps in order; the first failure stops them.
  run(steps: Step[], state: State): StepFailure | null {
    for (const step of steps) {
      let failure: StepFailure | null;
      try {
        failure = this.step(step, state);
      } catch (error) {
        if (error instanceof PatternTooSlow) error.line ??= step.line;
        throw error;
      }
      if (failure) return failure;
    }
    return null;
  }

  step(step: Step, state: State): StepFailure | null {
    const ctx = this.ctx;
    const fail = (expected: string, at = state.cursor): StepFailure => ({
      line: step.line,
      expected,
      at,
    });

    switch (step.op) {
      case "expect":
      case "skip": {
        if ("words" in step) {
          const match = matchWordCount(
            ctx,
            skipGap(ctx.text, state.cursor),
            step.words,
            step.words,
          );
          if (!match) return fail(`${step.words} words`);
          state.cursor = match.end;
          return null;
        }
        const match = first(ctx, step.match, state.cursor);
        if (!match) return fail(describeAll(step.match));
        state.cursor = match.end;
        return null;
      }
      case "find": {
        const limit =
          step.within === undefined
            ? Infinity
            : wordsLimit(ctx.text, state.cursor, step.within);
        const match = search(ctx, step.match, state.cursor, limit);
        if (!match) {
          const within =
            step.within === undefined ? "" : ` within ${step.within} words`;
          return fail(`${describeAll(step.match)}${within}`);
        }
        state.cursor = match.end;
        return null;
      }
      case "capture": {
        if ("pattern" in step) {
          const match = matchAtCursor(
            { pattern: step.pattern },
            ctx,
            state.cursor,
          );
          if (!match) return fail(describeMatcher({ pattern: step.pattern }));
          for (const group of step.groups) {
            const text = match.groups?.[group] ?? null;
            set(state, group, text === null ? null : { type: "text", text });
          }
          state.cursor = match.end;
          return null;
        }
        if ("until" in step) {
          const start = skipGap(ctx.text, state.cursor);
          const match = search(ctx, step.until, start);
          const end = match
            ? trailingGap(ctx.text.slice(0, match.start), start)
            : start;
          if (!match || end <= start) {
            return fail(`text before ${describeAll(step.until)}`, start);
          }
          set(state, step.name, {
            type: "text",
            text: ctx.text.slice(start, end),
          });
          state.cursor = match.start;
          return null;
        }
        const match = first(ctx, step.match, state.cursor);
        if (!match) return fail(describeAll(step.match));
        set(state, step.name, match.value);
        state.cursor = match.end;
        return null;
      }
      case "check": {
        const value = evaluate(step.expr, { vars: state.vars, ctx });
        return value?.type === "boolean" && value.value
          ? null
          : fail("the check to be true");
      }
      case "let":
        set(state, step.name, evaluate(step.expr, { vars: state.vars, ctx }));
        return null;
      case "use":
        return this.run(this.defines[step.name], state);
      case "optional": {
        const saved = copy(state);
        if (this.run(step.steps, state)) restore(state, saved);
        return null;
      }
      case "either": {
        let furthest: StepFailure | null = null;
        for (const branch of step.branches) {
          const attempt = copy(state);
          const failure = this.run(branch, attempt);
          if (!failure) {
            restore(state, attempt);
            return null;
          }
          if (!furthest || failure.at > furthest.at) furthest = failure;
        }
        return furthest;
      }
    }
  }
}
