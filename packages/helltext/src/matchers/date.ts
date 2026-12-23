import { fold } from "../case";
import type { DateOptions } from "../compiled";
import { isDate, type CalendarDate } from "../value";
import {
  digitsAt,
  isDigit,
  isLetter,
  lettersAt,
  type Match,
  type MatchContext,
} from "./context";

// SPEC.md section 12.5.

export const ENGLISH_MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
].map((name) => [name]);

export const ENGLISH_WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
].map((name) => [name]);

const SEPARATORS = new Set(["/", "-", ".", " "]);
const ORDINALS = new Set(["st", "nd", "rd", "th"]);

type Parsed = { end: number; year: number | null; month: number; day: number };

// A name from a list at `pos`: three or more letters that start one of its
// names. Its index and end, with a trailing "." when a space follows.
export function nameAt(
  text: string,
  pos: number,
  lists: string[][],
): { index: number; end: number } | null {
  const letters = lettersAt(text, pos);
  if ([...letters].length < 3) return null;
  const folded = fold(letters);
  const index = lists.findIndex((names) =>
    names.some((name) => fold(name).startsWith(folded)),
  );
  if (index === -1) return null;
  return { index, end: dotted(text, pos + letters.length) };
}

// Past a "." that ends a day or a name, as in "3. Okt. 2026".
function dotted(text: string, end: number): number {
  return text[end] === "." && text[end + 1] === " " ? end + 1 : end;
}

function dayOrMonth(digits: string): number | null {
  return digits.length >= 1 && digits.length <= 2 ? Number(digits) : null;
}

function yearOf(ctx: MatchContext, digits: string): number | null {
  if (digits.length === 4) return Number(digits);
  if (digits.length !== 2) return null;
  const pivot = ctx.defaults.pivot ?? 2000;
  const year = pivot - (pivot % 100) + Number(digits);
  return year < pivot ? year + 100 : year;
}

// A year after `sep` at `pos`, if one follows.
function yearAfter(
  ctx: MatchContext,
  pos: number,
  sep: string,
): { end: number; year: number } | null {
  if (ctx.text[pos] !== sep || !isDigit(ctx.text[pos + 1] ?? "")) return null;
  const digits = digitsAt(ctx.text, pos + 1);
  const year = yearOf(ctx, digits);
  return year === null ? null : { end: pos + 1 + digits.length, year };
}

function numeric(
  ctx: MatchContext,
  pos: number,
  options: DateOptions,
): Parsed | null {
  const text = ctx.text;
  const first = digitsAt(text, pos);
  const sep = text[pos + first.length] ?? "";
  if (!SEPARATORS.has(sep)) return null;
  const second = digitsAt(text, pos + first.length + 1);
  const afterSecond = pos + first.length + 1 + second.length;
  if (second === "") return null;

  if (first.length === 4) {
    if (text[afterSecond] !== sep) return null;
    const third = digitsAt(text, afterSecond + 1);
    const month = dayOrMonth(second);
    const day = dayOrMonth(third);
    if (month === null || day === null) return null;
    return {
      end: afterSecond + 1 + third.length,
      year: Number(first),
      month,
      day,
    };
  }

  const a = dayOrMonth(first);
  const b = dayOrMonth(second);
  if (a === null || b === null) return null;
  const monthFirst = (options.order ?? ctx.defaults.dates) === "month-first";
  const [day, month] = monthFirst ? [b, a] : [a, b];
  const year = yearAfter(ctx, afterSecond, sep);
  if (year) return { end: year.end, year: year.year, month, day };
  if (text[afterSecond] === sep && isDigit(text[afterSecond + 1] ?? "")) {
    return null;
  }
  return options.yearOptional
    ? { end: afterSecond, year: null, month, day }
    : null;
}

function dayWithEnding(
  text: string,
  pos: number,
): { day: number; end: number } | null {
  const digits = digitsAt(text, pos);
  const day = dayOrMonth(digits);
  if (day === null) return null;
  let end = pos + digits.length;
  const letters = lettersAt(text, end);
  if (ORDINALS.has(fold(letters))) end += letters.length;
  else if (letters !== "") return null;
  return { day, end: dotted(text, end) };
}

function named(
  ctx: MatchContext,
  pos: number,
  options: DateOptions,
  months: string[][],
): Parsed | null {
  const text = ctx.text;
  const withoutYear = (end: number, month: number, day: number) =>
    options.yearOptional ? { end, year: null, month, day } : null;

  if (isDigit(text[pos] ?? "")) {
    const day = dayWithEnding(text, pos);
    if (!day) return null;
    const sep = text[day.end] ?? "";
    if (!SEPARATORS.has(sep)) return null;
    const month = nameAt(text, day.end + 1, months);
    if (!month) return null;
    const year = yearAfter(ctx, month.end, sep);
    if (year)
      return {
        end: year.end,
        year: year.year,
        month: month.index + 1,
        day: day.day,
      };
    return withoutYear(month.end, month.index + 1, day.day);
  }

  const month = nameAt(text, pos, months);
  if (!month) return null;
  const sep = text[month.end] ?? "";
  if (!SEPARATORS.has(sep)) return null;
  const day = dayWithEnding(text, month.end + 1);
  if (!day) return null;
  const comma = text[day.end] === "," ? day.end + 1 : day.end;
  const year = yearAfter(ctx, comma, sep);
  if (year)
    return {
      end: year.end,
      year: year.year,
      month: month.index + 1,
      day: day.day,
    };
  return withoutYear(day.end, month.index + 1, day.day);
}

// The year that puts the day closest to, and not after, today.
function inferYear(today: CalendarDate, month: number, day: number): number {
  const later =
    month > today.month || (month === today.month && day > today.day);
  return later ? today.year - 1 : today.year;
}

function dateAt(
  ctx: MatchContext,
  pos: number,
  options: DateOptions,
): Match | null {
  const months = ctx.defaults.months ?? ENGLISH_MONTHS;
  const parsed = isDigit(ctx.text[pos] ?? "")
    ? (numeric(ctx, pos, options) ?? named(ctx, pos, options, months))
    : named(ctx, pos, options, months);
  if (!parsed) return null;
  let year = parsed.year;
  if (year === null) {
    if (!ctx.today) return null;
    year = inferYear(ctx.today, parsed.month, parsed.day);
  }
  if (!isDate(year, parsed.month, parsed.day)) return null;
  return {
    start: pos,
    end: parsed.end,
    value: { type: "date", year, month: parsed.month, day: parsed.day },
  };
}

export function matchDate(
  ctx: MatchContext,
  pos: number,
  options: DateOptions,
): Match | null {
  const text = ctx.text;
  if (isLetter(text[pos] ?? "")) {
    const weekday = nameAt(
      text,
      pos,
      ctx.defaults.weekdays ?? ENGLISH_WEEKDAYS,
    );
    if (weekday) {
      let at = weekday.end;
      if (text[at] === ",") at++;
      if (text[at] === " ") {
        const date = dateAt(ctx, at + 1, options);
        if (date) return { ...date, start: pos };
      }
    }
  }
  return dateAt(ctx, pos, options);
}
