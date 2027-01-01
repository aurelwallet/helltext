import type { Expr, FunctionName, Literal, Matcher } from "../compiled";
import {
  add,
  compare as compareDecimals,
  fromNumber,
  multiply,
  negate,
  round,
  subtract,
  type Decimal,
} from "../decimal";
import { LIMITS } from "../limits";
import { matchAt, type MatchContext } from "../matchers";
import { normalise, words } from "../message";
import type { Value } from "../value";
import { zoneOffset } from "./zone";

// SPEC.md section 13. Anything that can't be worked out is none (null).

export type Scope = { vars: Map<string, Value>; ctx: MatchContext };

type Money = Extract<Value, { type: "money" }>;

function literal(value: Literal): Value | null {
  if (value === null) return null;
  if (typeof value === "string") return { type: "text", text: value };
  if (typeof value === "number")
    return { type: "number", value: fromNumber(value) };
  return { type: "boolean", value };
}

const bool = (value: boolean): Value => ({ type: "boolean", value });

function decimalsOf(ctx: MatchContext, currency: string): number {
  return ctx.host.currencies.get(currency)?.decimals ?? 0;
}

// A number, or money in major units.
function major(ctx: MatchContext, value: Value): Decimal | null {
  if (value.type === "number") return value.value;
  if (value.type === "money") {
    return {
      units: BigInt(value.minor),
      scale: decimalsOf(ctx, value.currency),
    };
  }
  return null;
}

// Money from major units, rounded to the minor unit, half away from zero.
function moneyOf(
  ctx: MatchContext,
  amount: Decimal,
  currency: string,
): Value | null {
  const found = ctx.host.currencies.get(currency);
  if (!found) return null;
  const minor = Number(round(amount, found.decimals));
  return Number.isSafeInteger(minor)
    ? { type: "money", minor, currency }
    : null;
}

function fitText(text: string): Value | null {
  return text.length > LIMITS.textLength ? null : { type: "text", text };
}

function fits(value: Decimal): boolean {
  return (
    value.scale <= LIMITS.decimalDigits &&
    (value.units < 0n ? -value.units : value.units).toString().length <=
      LIMITS.decimalDigits
  );
}

function arithmetic(
  ctx: MatchContext,
  op: "+" | "-" | "*",
  a: Value,
  b: Value,
): Value | null {
  // Text joins with +: "MPESA REF: " + code.
  if (a.type === "text" && b.type === "text") {
    return op === "+" ? fitText(a.text + b.text) : null;
  }
  const x = major(ctx, a);
  const y = major(ctx, b);
  if (!x || !y) return null;
  const result =
    op === "+" ? add(x, y) : op === "-" ? subtract(x, y) : multiply(x, y);
  if (!fits(result)) return null;
  if (a.type === "number" && b.type === "number")
    return { type: "number", value: result };
  if (a.type === "money" && b.type === "money") {
    if (op === "*" || a.currency !== b.currency) return null;
    return moneyOf(ctx, result, a.currency);
  }
  return moneyOf(ctx, result, (a.type === "money" ? a : (b as Money)).currency);
}

function seconds(value: {
  hour: number;
  minute: number;
  second: number;
}): number {
  return value.hour * 3600 + value.minute * 60 + value.second;
}

function instant(value: Extract<Value, { type: "datetime" }>): number {
  return (
    Date.UTC(value.year, value.month - 1, value.day) / 1000 +
    seconds(value) -
    value.offset * 60
  );
}

function sign(n: number | bigint): -1 | 0 | 1 {
  return n < 0 ? -1 : n > 0 ? 1 : 0;
}

// Ordering of two values, or null if they can't be compared.
export function compare(
  ctx: MatchContext,
  a: Value,
  b: Value,
): -1 | 0 | 1 | null {
  if (a.type === "money" && b.type === "money") {
    return a.currency === b.currency ? sign(a.minor - b.minor) : null;
  }
  const x = major(ctx, a);
  const y = major(ctx, b);
  if (x && y) return compareDecimals(x, y);
  if (a.type === "date" && b.type === "date") {
    return sign(a.year - b.year || a.month - b.month || a.day - b.day);
  }
  if (a.type === "time" && b.type === "time") {
    if ((a.offset === null) !== (b.offset === null)) return null;
    return sign(
      seconds(a) - (a.offset ?? 0) * 60 - (seconds(b) - (b.offset ?? 0) * 60),
    );
  }
  if (a.type === "datetime" && b.type === "datetime") {
    return sign(instant(a) - instant(b));
  }
  return null;
}

export function equal(
  ctx: MatchContext,
  a: Value | null,
  b: Value | null,
): boolean {
  if (a === null || b === null) return a === b;
  if (a.type === "text" && b.type === "text") return a.text === b.text;
  if (a.type === "phone" && b.type === "phone") return a.phone === b.phone;
  if (a.type === "boolean" && b.type === "boolean") return a.value === b.value;
  return compare(ctx, a, b) === 0;
}

function textArg(value: Value | null): string | null {
  return value?.type === "text" ? value.text : null;
}

// `t`, trimmed, read whole by a matcher.
function readWhole(
  scope: Scope,
  matcher: Matcher,
  value: Value | null,
): Value | null {
  const t = textArg(value);
  if (t === null) return null;
  const text = normalise(t);
  const match = matchAt(matcher, { ...scope.ctx, text }, 0);
  return match && match.end === text.length ? match.value : null;
}

function count(pattern: RegExp, text: string): number {
  return text.match(pattern)?.length ?? 0;
}

// Each part of a hyphenated word too: EXAMPLE-TOWN → Example-Town. A
// part already in mixed case keeps it (JaneAnn, McDonald); only its
// first letter is raised, after any bracket or quote: (BROWN) → (Brown).
function nameWord(word: string): string {
  return word
    .split("-")
    .map((part) => {
      const opening = /^[\p{Ps}\p{Pi}"']*/u.exec(part)?.[0] ?? "";
      const [first = "", ...rest] = [...part.slice(opening.length)];
      const tail = rest.join("");
      return (
        opening +
        first.toUpperCase() +
        (/\p{Ll}/u.test(tail) ? tail : tail.toLowerCase())
      );
    })
    .join("-");
}

const number = (n: number): Value => ({ type: "number", value: fromNumber(n) });

function call(name: FunctionName, args: Expr[], scope: Scope): Value | null {
  if (name === "coalesce") {
    for (const arg of args) {
      const value = evaluate(arg, scope);
      if (value !== null) return value;
    }
    return null;
  }
  if (name === "received") return scope.ctx.received;
  const values = args.map((arg) => evaluate(arg, scope));
  if (values.some((value) => value === null)) {
    // Every other function returns none for a none argument.
    return null;
  }
  const [first, second, third] = values as Value[];
  const t = textArg(first);
  const ctx = scope.ctx;
  switch (name) {
    case "words":
      return t === null ? null : number(words(normalise(t)).length);
    case "letters":
      return t === null ? null : number(count(/\p{L}/gu, t));
    case "digits":
      return t === null ? null : number(count(/\p{Nd}/gu, t));
    case "length":
      return t === null ? null : number([...t].length);
    case "caps":
      return t === null ? null : bool(!/[\p{Ll}\p{Lt}]/u.test(t));
    case "upper":
      return t === null ? null : { type: "text", text: t.toUpperCase() };
    case "lower":
      return t === null ? null : { type: "text", text: t.toLowerCase() };
    case "trim":
      return t === null ? null : { type: "text", text: t.trim() };
    case "name":
      return t === null
        ? null
        : {
            type: "text",
            text: normalise(t)
              .split(" ")
              .filter(Boolean)
              .map(nameWord)
              .join(" "),
          };
    case "replace": {
      const from = textArg(second);
      const to = textArg(third);
      if (t === null || from === null || to === null) return null;
      if (from === "") return { type: "text", text: t };
      const parts = t.split(from);
      // Sized before it's made: many matches replaced by long text.
      const size = t.length + (parts.length - 1) * (to.length - from.length);
      return size > LIMITS.textLength ? null : fitText(parts.join(to));
    }
    case "datetime": {
      if (first.type !== "date" || second.type !== "time") return null;
      const zone = third ? textArg(third) : null;
      if (third && zone === null) return null;
      const local = {
        ...first,
        hour: second.hour,
        minute: second.minute,
        second: second.second,
      };
      const defaultZone = ctx.defaults.timezone;
      const offset =
        zone !== null
          ? zoneOffset(zone, local)
          : (second.offset ??
            (defaultZone ? zoneOffset(defaultZone, local) : null));
      return offset === null ? null : { ...local, type: "datetime", offset };
    }
    case "time":
      return readWhole(scope, { time: {} }, first);
    case "money": {
      const currency = second
        ? textArg(second)
        : (ctx.defaults.currency ?? null);
      if (first.type !== "number" || currency === null) return null;
      return moneyOf(ctx, first.value, currency);
    }
    case "asMoney": {
      const currency = second ? textArg(second) : undefined;
      if (currency === null) return null;
      return readWhole(scope, { money: currency ? { currency } : {} }, first);
    }
    case "asNumber":
      return readWhole(scope, { number: {} }, first);
    case "asDate": {
      const order = second ? textArg(second) : undefined;
      if (
        order !== undefined &&
        order !== "day-first" &&
        order !== "month-first"
      )
        return null;
      return readWhole(scope, { date: order ? { order } : {} }, first);
    }
    case "asTime": {
      const clock = second ? textArg(second) : undefined;
      if (
        clock !== undefined &&
        clock !== "12h" &&
        clock !== "24h" &&
        clock !== "either"
      ) {
        return null;
      }
      return readWhole(scope, { time: clock ? { clock } : {} }, first);
    }
    case "asPhone":
      return readWhole(scope, { phone: {} }, first);
  }
}

export function evaluate(expr: Expr, scope: Scope): Value | null {
  if ("value" in expr) return literal(expr.value);
  if ("var" in expr) return scope.vars.get(expr.var) ?? null;
  if ("call" in expr) return call(expr.call, expr.args, scope);
  const ctx = scope.ctx;
  switch (expr.op) {
    case "=":
    case "!=": {
      const same = equal(
        ctx,
        evaluate(expr.left, scope),
        evaluate(expr.right, scope),
      );
      return bool(expr.op === "=" ? same : !same);
    }
    case "in": {
      const value = evaluate(expr.arg, scope);
      if (value === null) return null;
      return bool(expr.values.some((v) => equal(ctx, value, literal(v))));
    }
    case "not": {
      const value = evaluate(expr.arg, scope);
      return value?.type === "boolean" ? bool(!value.value) : null;
    }
    case "neg": {
      const value = evaluate(expr.arg, scope);
      if (value?.type === "money") return { ...value, minor: -value.minor };
      return value?.type === "number"
        ? { type: "number", value: negate(value.value) }
        : null;
    }
    case "range": {
      const value = evaluate(expr.arg, scope);
      const amount = value && major(ctx, value);
      if (!amount) return null;
      return bool(
        compareDecimals(amount, fromNumber(expr.min)) >= 0 &&
          compareDecimals(amount, fromNumber(expr.max)) <= 0,
      );
    }
  }
  const left = evaluate(expr.left, scope);
  const right = evaluate(expr.right, scope);
  if (left === null || right === null) return null;
  switch (expr.op) {
    case "and":
    case "or":
      if (left.type !== "boolean" || right.type !== "boolean") return null;
      return bool(
        expr.op === "and"
          ? left.value && right.value
          : left.value || right.value,
      );
    case "+":
    case "-":
    case "*":
      return arithmetic(ctx, expr.op, left, right);
    default: {
      const order = compare(ctx, left, right);
      if (order === null) return null;
      const holds = {
        "<": order < 0,
        "<=": order <= 0,
        ">": order > 0,
        ">=": order >= 0,
      };
      return bool(holds[expr.op]);
    }
  }
}
