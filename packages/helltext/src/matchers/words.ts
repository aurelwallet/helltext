import { fold } from "../case";
import {
  charAt,
  charBefore,
  isPunctuation,
  isWordEnd,
  isWordStart,
  skipGap,
} from "../message";
import { text } from "../value";
import { foldedAt, isLetter, type Match, type MatchContext } from "./context";

// SPEC.md section 12.1: "…" and ~"…".

const FUZZY_LETTERS = 5;

// Whether a and b are at most one edit apart: a character added, removed,
// changed, or swapped with its neighbour.
export function withinOneEdit(a: string[], b: string[]): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return true;
  const rest = (x: string[], from: number) => x.slice(from).join("\u0000");
  if (a.length === b.length) {
    if (rest(a, i + 1) === rest(b, i + 1)) return true;
    return (
      a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      rest(a, i + 2) === rest(b, i + 2)
    );
  }
  return a.length > b.length
    ? rest(a, i + 1) === rest(b, i)
    : rest(a, i) === rest(b, i + 1);
}

function letterCount(word: string): number {
  return [...word].filter(isLetter).length;
}

// The end of the code points from `pos`, or null if the text runs out.
function codePointsEnd(
  text: string,
  pos: number,
  count: number,
): number | null {
  let end = pos;
  for (let i = 0; i < count; i++) {
    const char = charAt(text, end);
    if (!char) return null;
    end += char.length;
  }
  return end;
}

function wordEndAt(
  message: string,
  pos: number,
  word: string,
  fuzzy: boolean,
): number | null {
  const folded = fold(word);
  const exact = foldedAt(message, pos, folded);
  if (exact !== null && isWordEnd(message, exact)) return exact;
  if (!fuzzy || letterCount(word) < FUZZY_LETTERS) return null;
  const wanted = [...folded];
  for (const length of [wanted.length, wanted.length - 1, wanted.length + 1]) {
    const end = codePointsEnd(message, pos, length);
    if (end === null || !isWordEnd(message, end)) continue;
    const found = message.slice(pos, end);
    if (found.includes(" ")) continue;
    if (withinOneEdit([...fold(found)], wanted)) return end;
  }
  return null;
}

export function matchWords(
  ctx: MatchContext,
  pos: number,
  words: string[],
  fuzzy: boolean,
): Match | null {
  if (!isWordStart(ctx.text, pos)) return null;
  let end = pos;
  for (const [index, word] of words.entries()) {
    const at = index === 0 ? pos : skipGap(ctx.text, end);
    const wordEnd = wordEndAt(ctx.text, at, word, fuzzy);
    if (wordEnd === null) return null;
    end = wordEnd;
  }
  return { start: pos, end, value: text(ctx.text.slice(pos, end)) };
}

// SPEC.md section 12.8: word and words(N..M).

function isSeparator(char: string): boolean {
  return char === " " || isPunctuation(char);
}

// The word whose run of non-space characters starts at `pos`.
function wordAt(
  message: string,
  pos: number,
): { start: number; end: number } | null {
  let start = pos;
  let end = pos;
  let char = charAt(message, end);
  while (char && char !== " ") {
    end += char.length;
    char = charAt(message, end);
  }
  for (char = charAt(message, start); start < end && isPunctuation(char);) {
    start += char.length;
    char = charAt(message, start);
  }
  for (char = charBefore(message, end); end > start && isPunctuation(char);) {
    end -= char.length;
    char = charBefore(message, end);
  }
  return start < end ? { start, end } : null;
}

export function matchWordCount(
  ctx: MatchContext,
  pos: number,
  min: number,
  max: number,
): Match | null {
  const message = ctx.text;
  const first = wordAt(message, pos);
  if (!first) return null;
  let count = 1;
  let end = first.end;
  while (count < max) {
    let next = end;
    for (let char = charAt(message, next); char && isSeparator(char);) {
      next += char.length;
      char = charAt(message, next);
    }
    const word = next < message.length ? wordAt(message, next) : null;
    if (!word) break;
    count++;
    end = word.end;
  }
  if (count < min) return null;
  return {
    start: pos,
    end,
    value: text(message.slice(first.start, end)),
  };
}
