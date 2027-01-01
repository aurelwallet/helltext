import { fold } from "../case";
import type { Defaults } from "../compiled";
import type { PreparedHost } from "../host";
import { charAt, charClass, isWordStart } from "../message";
import type { CalendarDate, Value } from "../value";
import type { Budget } from "./regex";

// What matchers read with: the normalised message, the file's defaults,
// the host, and the day the recipe runs (for dates without a year).
export type MatchContext = {
  text: string;
  defaults: Defaults;
  host: PreparedHost;
  today: CalendarDate | null;
  // When the message arrived, for received().
  received: Extract<Value, { type: "datetime" }> | null;
  // Worked out once per message, when first needed (wordStartsOf,
  // foldedOf).
  starts?: number[];
  folded?: string;
  // What's left of the message's pattern steps (section 17).
  patternSteps?: Budget;
};

// Every position where a word starts, in order.
export function wordStartsOf(ctx: MatchContext): number[] {
  if (!ctx.starts) {
    const starts: number[] = [];
    for (let pos = 0; pos < ctx.text.length;) {
      if (isWordStart(ctx.text, pos)) starts.push(pos);
      pos += charAt(ctx.text, pos).length;
    }
    ctx.starts = starts;
  }
  return ctx.starts;
}

// The message, case folded.
export function foldedOf(ctx: MatchContext): string {
  ctx.folded ??= fold(ctx.text);
  return ctx.folded;
}

export type Match = {
  start: number;
  end: number;
  // Null for `end`, which has no value.
  value: Value | null;
  // For patterns: each named group's text, or null if it took no part.
  groups?: Record<string, string | null>;
};

const LETTER = /^\p{L}$/u;
const MARK = /^\p{M}$/u;

export const isLetter = charClass(LETTER);
const isMark = charClass(MARK);
const isDecimal = charClass(/^\p{Nd}$/u);

export function isDigit(char: string): boolean {
  return char >= "0" && char <= "9" && char.length === 1;
}

// A letter or digit, or a combining mark on one: part of a word's body.
export function isAlphanumeric(char: string): boolean {
  return isLetter(char) || isDigit(char) || isDecimal(char) || isMark(char);
}

// ASCII digits from `pos`, as many as there are.
export function digitsAt(text: string, pos: number): string {
  let end = pos;
  while (isDigit(text[end] ?? "")) end++;
  return text.slice(pos, end);
}

// Letters from `pos`, as many as there are.
export function lettersAt(text: string, pos: number): string {
  let end = pos;
  for (
    let char = charAt(text, end);
    char && (isLetter(char) || isMark(char));
  ) {
    end += char.length;
    char = charAt(text, end);
  }
  return text.slice(pos, end);
}

// Whether `word` is at `pos`, compared case-insensitively; its end if so.
// `word` is already folded.
export function foldedAt(
  text: string,
  pos: number,
  word: string,
): number | null {
  // Most places don't start with the word: say so before slicing.
  const first = charAt(word, 0);
  if (first && fold(charAt(text, pos)) !== first) return null;
  let end = pos;
  let count = 0;
  const wanted = [...word].length;
  while (count < wanted) {
    const char = charAt(text, end);
    if (!char) return null;
    end += char.length;
    count++;
  }
  return fold(text.slice(pos, end)) === word ? end : null;
}

// Nothing that continues a word follows `pos`.
export function boundaryAt(text: string, pos: number): boolean {
  const char = charAt(text, pos);
  return char === "" || !isAlphanumeric(char);
}
