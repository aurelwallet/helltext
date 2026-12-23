import { LIMITS } from "./limits";

// SPEC.md section 4. Positions are UTF-16 offsets into the normalised
// message, always on a code point boundary.

const WHITE_SPACE = /\p{White_Space}+/gu;
const PUNCTUATION = /^\p{P}$/u;
const EDGE_PUNCTUATION = /^\p{P}+|\p{P}+$/gu;
const NON_SPACE = /[^ ]+/g;

// Punctuation that belongs to what matchers read, so gaps stop at it.
const KEPT = new Set(["-", "/", "+", "*", "#", "@", "%", "&", "'", "("]);

export type Word = { text: string; start: number; end: number };

export function normalise(raw: string): string {
  return raw.normalize("NFC").replace(WHITE_SPACE, " ").replace(/^ | $/g, "");
}

export function codePointLength(text: string): number {
  let length = 0;
  for (const _ of text) length++;
  return length;
}

// The normalised message, or null when it's over the length limit.
export function prepareMessage(raw: string): string | null {
  const text = normalise(raw);
  return codePointLength(text) > LIMITS.messageLength ? null : text;
}

export function charAt(text: string, pos: number): string {
  const unit = text.charCodeAt(pos);
  // Not half of a surrogate pair: one UTF-16 unit is the whole character.
  if (unit < 0xd800 || unit > 0xdfff) return text[pos];
  const code = text.codePointAt(pos);
  return code === undefined ? "" : String.fromCodePoint(code);
}

export function charBefore(text: string, pos: number): string {
  if (pos <= 0) return "";
  const low = text.charCodeAt(pos - 1);
  const high = text.charCodeAt(pos - 2);
  const pair =
    low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff;
  return text.slice(pair ? pos - 2 : pos - 1, pos);
}

// A Unicode class tested once per character met, not on every look:
// regular expressions with \p{…} are slow on phones (Hermes), and matching
// asks about the same characters again and again.
export function charClass(pattern: RegExp): (char: string) => boolean {
  const ascii = Array.from({ length: 128 }, (_, code) =>
    pattern.test(String.fromCharCode(code)),
  );
  const seen = new Map<string, boolean>();
  return (char) => {
    if (char.length === 1) {
      const code = char.charCodeAt(0);
      if (code < 128) return ascii[code];
    }
    let result = seen.get(char);
    if (result === undefined) {
      result = pattern.test(char);
      seen.set(char, result);
    }
    return result;
  };
}

export const isPunctuation = charClass(PUNCTUATION);

function isSeparator(char: string): boolean {
  return char === " " || isPunctuation(char);
}

export function isGapChar(char: string): boolean {
  return char === " " || (isPunctuation(char) && !KEPT.has(char));
}

export function isWordStart(text: string, pos: number): boolean {
  const char = charAt(text, pos);
  if (!char || isSeparator(char)) return false;
  return pos === 0 || isSeparator(charBefore(text, pos));
}

export function isWordEnd(text: string, pos: number): boolean {
  const char = charBefore(text, pos);
  if (!char || isSeparator(char)) return false;
  return pos === text.length || isSeparator(charAt(text, pos));
}

export function skipGap(text: string, pos: number): number {
  let at = pos;
  for (let char = charAt(text, at); char && isGapChar(char);) {
    at += char.length;
    char = charAt(text, at);
  }
  return at;
}

export function words(text: string): Word[] {
  const found: Word[] = [];
  for (const run of text.matchAll(NON_SPACE)) {
    let start = run.index;
    let end = start + run[0].length;
    for (const edge of run[0].matchAll(EDGE_PUNCTUATION)) {
      if (edge.index === 0) start += edge[0].length;
      else end -= edge[0].length;
    }
    if (start < end) found.push({ text: text.slice(start, end), start, end });
  }
  return found;
}
