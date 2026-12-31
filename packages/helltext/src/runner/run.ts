import type { CompiledFile, Recipe, Test } from "../compiled";
import { prepareHost, type Host, type PreparedHost } from "../host";
import { matchAt, searchPattern, type MatchContext } from "../matchers";
import { PatternTooSlow } from "../matchers/regex";
import { prepareMessage } from "../message";
import type { Value } from "../value";
import { LANGUAGE_VERSION } from "../version";
import { checkContract, type Contract } from "./contract";
import { evaluate, type Scope } from "./expressions";
import { writeValue, type Output, type Stack } from "./output";
import { foundAt, search, StepRunner, type State } from "./steps";
import { localTime } from "./zone";

// SPEC.md sections 10 and 16.

export type ReadOptions = {
  host: Host;
  contract?: Contract;
  // When the message arrived: for dates without a year, and received().
  // Default: now.
  now?: Date;
};

export type Failure = {
  recipe: string | null;
  line: number | "output" | null;
  reason: string;
  // The whole failure, as in section 16.
  message: string;
};

export type Result =
  | { result: "match"; recipe: string; output: Output; stacksOn?: Stack }
  | { result: "unsupported"; recipe: string }
  | { result: "unreadable"; failure: Failure }
  | { result: "none" };

const prepared = new WeakMap<Host, PreparedHost>();

function hostOf(host: Host): PreparedHost {
  let found = prepared.get(host);
  if (!found) {
    found = prepareHost(host);
    prepared.set(host, found);
  }
  return found;
}

function holds(ctx: MatchContext, test: Test): boolean {
  let result: boolean;
  if ("contains" in test) result = search(ctx, test.contains, 0) !== null;
  else if ("startsWith" in test)
    result = test.startsWith.some((m) => matchAt(m, ctx, 0) !== null);
  else result = searchPattern(ctx, 0, test.matches) !== null;
  return test.not ? !result : result;
}

type Attempt =
  | { ok: true; output: Output; stacksOn?: Stack }
  | { ok: false; failure: Failure; at: number };

function failure(
  recipe: string,
  line: number | "output",
  reason: string,
): Failure {
  const where = line === "output" ? "output" : `line ${line}`;
  return { recipe, line, reason, message: `${recipe}, ${where}: ${reason}` };
}

function fields(
  recipe: Recipe,
  scope: Scope,
  values: Map<string, Value>,
): void {
  const ctx = scope.ctx;
  for (const [name, field] of Object.entries(recipe.output)) {
    let value: Value | null;
    if ("message" in field) {
      const until = field.message.until;
      const match = until ? search(ctx, until, 0) : null;
      const text = match ? ctx.text.slice(0, match.start).trimEnd() : ctx.text;
      value = text === "" ? null : { type: "text", text };
    } else {
      const condition = field.if ? evaluate(field.if, scope) : null;
      if (field.if && !(condition?.type === "boolean" && condition.value))
        continue;
      value = evaluate(field.value, scope);
    }
    if (value) values.set(name, value);
  }
}

function attempt(
  file: CompiledFile,
  recipe: Recipe,
  ctx: MatchContext,
  contract: Contract | undefined,
): Attempt {
  const runner = new StepRunner(ctx, file.defines);
  const state: State = { cursor: 0, vars: new Map() };
  const failed = runner.run(recipe.steps, state);
  if (failed) {
    const found = foundAt(ctx.text, failed.at);
    const reason = `expected ${failed.expected}, found ${found ? JSON.stringify(found) : "the end of the message"}`;
    return {
      ok: false,
      failure: failure(recipe.name, failed.line, reason),
      at: failed.at,
    };
  }

  const values = new Map<string, Value>();
  const scope = { vars: state.vars, ctx };
  try {
    fields(recipe, scope, values);
  } catch (error) {
    if (error instanceof PatternTooSlow) error.line ??= "output";
    throw error;
  }

  const reason = contract ? checkContract(values, contract, ctx.host) : null;
  if (reason) {
    return {
      ok: false,
      failure: failure(recipe.name, "output", reason),
      at: state.cursor,
    };
  }
  const output: Output = {};
  for (const [name, value] of values) output[name] = writeValue(value);
  const stacksOn = recipe.stacksOn && stack(recipe.stacksOn, scope);
  return stacksOn ? { ok: true, output, stacksOn } : { ok: true, output };
}

// A line without a value, or `contains` without text, can't hold, so
// neither can the stack: the reading stands alone.
function stack(
  { match, ...relation }: NonNullable<Recipe["stacksOn"]>,
  scope: Scope,
): Stack | undefined {
  const lines: Stack["match"] = [];
  for (const { field, op, value } of match) {
    const found = evaluate(value, scope);
    if (!found || (op === "contains" && found.type !== "text")) return;
    lines.push({ field, op, value: writeValue(found) });
  }
  return { ...relation, match: lines };
}

// A pattern past the message's step limit (section 17) stops the reading.
function tooSlow(recipe: string, error: PatternTooSlow): Failure {
  const reason = error.message;
  if (error.line === null) {
    return { recipe, line: null, reason, message: `${recipe}: ${reason}` };
  }
  return failure(recipe, error.line, reason);
}

export function read(
  file: CompiledFile,
  message: string,
  options: ReadOptions,
): Result {
  if (file.language > LANGUAGE_VERSION) {
    const reason = "needs a newer version";
    return {
      result: "unreadable",
      failure: { recipe: null, line: null, reason, message: reason },
    };
  }
  const text = prepareMessage(message);
  if (text === null) return { result: "none" };
  const received = localTime(file.defaults.timezone, options.now ?? new Date());
  const ctx: MatchContext = {
    text,
    defaults: file.defaults,
    host: hostOf(options.host),
    today: { year: received.year, month: received.month, day: received.day },
    received: { type: "datetime", ...received },
  };

  let coming: string | null = null;
  let supportedApplied = false;
  let furthest: { failure: Failure; at: number } | null = null;
  for (const recipe of file.recipes) {
    let result: Attempt;
    try {
      if (!recipe.when.every((test) => holds(ctx, test))) continue;
      if (recipe.status === "coming") {
        if (!supportedApplied && coming === null) coming = recipe.name;
        continue;
      }
      supportedApplied = true;
      result = attempt(file, recipe, ctx, options.contract);
    } catch (error) {
      if (!(error instanceof PatternTooSlow)) throw error;
      return { result: "unreadable", failure: tooSlow(recipe.name, error) };
    }
    if (result.ok) {
      const { output, stacksOn } = result;
      return stacksOn
        ? { result: "match", recipe: recipe.name, output, stacksOn }
        : { result: "match", recipe: recipe.name, output };
    }
    if (!furthest || result.at > furthest.at) furthest = result;
  }
  if (coming !== null) return { result: "unsupported", recipe: coming };
  if (furthest) return { result: "unreadable", failure: furthest.failure };
  return { result: "none" };
}
