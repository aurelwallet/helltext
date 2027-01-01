import type { Pattern } from "../compiled";
import { LIMITS } from "../limits";
import { text } from "../value";
import type { Match, MatchContext } from "./context";
import { Regex, type Budget, type RegexMatch } from "./regex";

// SPEC.md section 12.9. A pattern sees the message from the cursor on, so
// `^` is the cursor and `$` the end of the message.

const compiled = new WeakMap<Pattern, Regex>();

function regexOf(pattern: Pattern): Regex {
  let found = compiled.get(pattern);
  if (!found) {
    found = new Regex(pattern.source, pattern.flags);
    compiled.set(pattern, found);
  }
  return found;
}

function budgetOf(ctx: MatchContext): Budget {
  ctx.patternSteps ??= { steps: LIMITS.patternSteps };
  return ctx.patternSteps;
}

function toMatch(
  re: Regex,
  found: RegexMatch,
  input: string,
  offset: number,
): Match {
  const slice = (group: number) => {
    const [from, to] = [found.slots[group * 2], found.slots[group * 2 + 1]];
    return from === -1 || to === -1 ? null : input.slice(from, to);
  };
  const groups: Record<string, string | null> = {};
  for (const [name, indices] of re.names) {
    const group = indices.find(
      (i) => found.slots[i * 2] !== -1 && found.slots[i * 2 + 1] !== -1,
    );
    groups[name] = group === undefined ? null : slice(group);
  }
  // Group 1 if there is one, else the whole match.
  const captured = slice(re.groupCount > 0 ? 1 : 0);
  return {
    start: offset + found.index,
    end: offset + found.end,
    value: captured === null ? null : text(captured),
    groups,
  };
}

export function matchPattern(
  ctx: MatchContext,
  pos: number,
  pattern: Pattern,
): Match | null {
  const re = regexOf(pattern);
  const rest = ctx.text.slice(pos);
  const found = re.matchAt(rest, 0, budgetOf(ctx));
  return found ? toMatch(re, found, rest, pos) : null;
}

// The earliest match at or after `from`, at any position.
export function searchPattern(
  ctx: MatchContext,
  from: number,
  pattern: Pattern,
): Match | null {
  const re = regexOf(pattern);
  const rest = ctx.text.slice(from);
  const found = re.search(rest, 0, budgetOf(ctx));
  return found ? toMatch(re, found, rest, from) : null;
}
