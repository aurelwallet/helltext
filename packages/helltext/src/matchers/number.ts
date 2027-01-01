import { fold } from "../case";
import type { MoneyOptions, NumberOptions } from "../compiled";
import {
  compare,
  decimal,
  fromNumber,
  toMinor,
  type Decimal,
} from "../decimal";
import type { Mark } from "../host";
import { charAt } from "../message";
import {
  DEFAULT_NUMBER_FORMAT,
  parseNumberFormat,
  type NumberFormat,
} from "../number-format";
import {
  boundaryAt,
  digitsAt,
  foldedAt,
  isLetter,
  type Match,
  type MatchContext,
} from "./context";

// SPEC.md sections 12.3 and 12.4.

type Read = { end: number; value: Decimal };

function formatOf(ctx: MatchContext, format: string | undefined): NumberFormat {
  return parseNumberFormat(
    format ?? ctx.defaults.numbers ?? DEFAULT_NUMBER_FORMAT,
  )!;
}

// Group sizes that are allowed, first to last.
function groupsValid(groups: string[], indian: boolean): boolean {
  const [first, ...rest] = groups;
  const last = rest[rest.length - 1];
  if (!indian) {
    return first.length <= 3 && rest.every((g) => g.length === 3);
  }
  return (
    first.length <= 2 &&
    last.length === 3 &&
    rest.slice(0, -1).every((g) => g.length === 2)
  );
}

// Digits in a number format, unsigned, at `pos`.
export function readNumber(
  text: string,
  pos: number,
  format: NumberFormat,
  negative = false,
): Read | null {
  const first = digitsAt(text, pos);
  if (first === "") return null;
  let end = pos + first.length;
  const groups = [first];
  const { group } = format;
  while (group !== null && text[end] === group && digitsAt(text, end + 1)) {
    const digits = digitsAt(text, end + 1);
    groups.push(digits);
    end += 1 + digits.length;
  }
  if (groups.length > 1 && !groupsValid(groups, format.indian)) return null;
  let fraction = "";
  if (text[end] === format.decimal && digitsAt(text, end + 1)) {
    fraction = digitsAt(text, end + 1);
    end += 1 + fraction.length;
  }
  return { end, value: decimal(groups.join(""), fraction, negative) };
}

// Only decimals, right after a symbol, as many as the currency has: ".50"
// in "$.50".
function fractionAt(
  text: string,
  pos: number,
  format: NumberFormat,
  places: number,
): Read | null {
  if (text[pos] !== format.decimal) return null;
  const fraction = digitsAt(text, pos + 1);
  if (fraction === "" || fraction.length > places) return null;
  return {
    end: pos + 1 + fraction.length,
    value: decimal("0", fraction, false),
  };
}

export function matchNumber(
  ctx: MatchContext,
  pos: number,
  options: NumberOptions,
) {
  const sign = options.signed ? ctx.text[pos] : undefined;
  const signed = sign === "-" || sign === "+";
  const read = readNumber(
    ctx.text,
    signed ? pos + 1 : pos,
    formatOf(ctx, options.format),
    sign === "-",
  );
  if (!read) return null;
  if (options.integer && read.value.scale > 0) return null;
  if (
    options.min !== undefined &&
    compare(read.value, fromNumber(options.min)) < 0
  ) {
    return null;
  }
  if (
    options.max !== undefined &&
    compare(read.value, fromNumber(options.max)) > 0
  ) {
    return null;
  }
  return {
    start: pos,
    end: read.end,
    value: { type: "number" as const, value: read.value },
  };
}

type Found = { end: number; mark: Mark; word: boolean };

// A currency mark at `pos`: a code, or a symbol, followed by "." if it
// ends in a letter. After the number, a code not in capitals is "refused":
// "500 usd" isn't money.
function markAt(
  ctx: MatchContext,
  pos: number,
  allowed: string[] | undefined,
  afterNumber = false,
): Found | "refused" | null {
  const only = allowed?.map(fold);
  let refused = false;
  for (const mark of ctx.host.marks) {
    if (only && !only.includes(mark.folded)) continue;
    let end = foldedAt(ctx.text, pos, mark.folded);
    if (end === null) continue;
    const word = /\p{L}$/u.test(mark.folded);
    // A mark that ends in a letter can't run on into a word: "KESX".
    if (word && isLetter(charAt(ctx.text, end))) continue;
    if (afterNumber && mark.isCode) {
      const written = ctx.text.slice(pos, end);
      if (written !== written.toUpperCase()) {
        refused = true;
        continue;
      }
    }
    // A word may be shortened with a dot ("Rs."). After a symbol, matchMoney
    // decides: "$.50" is 0.50, "₹.500" is 500.
    if (word && !mark.isCode && ctx.text[end] === ".") end++;
    return { end, mark, word };
  }
  return refused ? "refused" : null;
}

function currencyOf(
  ctx: MatchContext,
  mark: Mark | null,
  option: string | undefined,
): string | null {
  const fallback = option ?? ctx.defaults.currency ?? null;
  if (!mark) return fallback;
  if (mark.codes.length === 1) return mark.codes[0];
  return fallback !== null && mark.codes.includes(fallback) ? fallback : null;
}

function negativeWordAt(
  ctx: MatchContext,
  pos: number,
  words: string[],
): number | null {
  const at = ctx.text[pos] === " " ? pos + 1 : pos;
  for (const word of [...words].sort((a, b) => b.length - a.length)) {
    const end = foldedAt(ctx.text, at, fold(word));
    if (end !== null && boundaryAt(ctx.text, end)) return end;
  }
  return null;
}

export function matchMoney(
  ctx: MatchContext,
  pos: number,
  options: MoneyOptions,
): Match | null {
  const text = ctx.text;
  const format = formatOf(ctx, options.format);
  let at = pos;
  let negative = false;
  let signSeen = false;
  const paren = options.signed === true && text[at] === "(";
  if (paren) at++;
  const sign = () => {
    if (!options.signed || signSeen || paren) return;
    if (text[at] === "-" || text[at] === "+") {
      negative = text[at] === "-";
      signSeen = true;
      at++;
    }
  };

  sign();
  const before = markAt(ctx, at, options.marks);
  let found = before === "refused" ? null : before;
  let places: number | null = null;
  if (found && !found.word) {
    const code = currencyOf(ctx, found.mark, options.currency);
    places = code === null ? 0 : (ctx.host.currencies.get(code)?.decimals ?? 0);
  }
  if (found) {
    at = found.end;
    // A dot after a symbol that isn't a decimal point shortens it: "₹.500".
    if (places !== null && text[at] === ".") {
      if (!fractionAt(text, at, format, places)) at++;
    }
    if (text[at] === " ") at++;
    sign();
  }
  const number =
    readNumber(text, at, format, false) ??
    (places !== null ? fractionAt(text, at, format, places) : null);
  if (!number) return null;
  at = number.end;
  if (!found) {
    const after = markAt(
      ctx,
      text[at] === " " ? at + 1 : at,
      options.marks,
      true,
    );
    if (after === "refused") return null;
    if (after) {
      found = after;
      at = after.end;
    }
  }
  if (paren) {
    if (text[at] !== ")") return null;
    at++;
    negative = true;
  }
  if (options.negative) {
    const end = negativeWordAt(ctx, at, options.negative);
    if (end !== null) {
      negative = true;
      at = end;
    }
  }

  if (options.mark === "required" && !found) return null;
  if (options.mark === "none" && found) return null;
  const code = currencyOf(ctx, found?.mark ?? null, options.currency);
  const currency = code === null ? undefined : ctx.host.currencies.get(code);
  if (!currency) return null;
  const minor = toMinor(number.value, currency.decimals);
  if (minor === null) return null;
  const amount = Number(negative ? -minor : minor);
  if (!Number.isSafeInteger(amount)) return null;
  return {
    start: pos,
    end: at,
    value: { type: "money", minor: amount, currency: currency.code },
  };
}
