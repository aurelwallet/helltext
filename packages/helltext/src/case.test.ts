import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fold, sameText } from "./case";

const SYNTAX = /[\\^$.*+?()[\]{}|/]/g;

// Whether a `/…/iu` pattern of `a` matches all of `b`.
function patternSame(a: string, b: string): boolean {
  return new RegExp(`^${a.replace(SYNTAX, "\\$&")}$`, "iu").test(b);
}

const cased = fc.constantFrom(
  "a",
  "A",
  "i",
  "I",
  "\u0131",
  "İ",
  "ß",
  "ẞ",
  "s",
  "S",
  "ſ",
  "σ",
  "ς",
  "Σ",
  "k",
  "K",
  "\u212a",
  "ᾀ",
  "ᾈ",
  "Ꭰ",
  "ꭰ",
  "Ǆ",
  "ǅ",
  "ǆ",
  "𐐀",
  "𐐨",
);

const text = fc.oneof(
  fc.string({ unit: cased, maxLength: 6 }),
  fc.string({ unit: "grapheme", maxLength: 6 }),
);

describe("case folding (4.4)", () => {
  it("ignores case", () => {
    expect(sameText("PAYMENT Received", "payment received")).toBe(true);
    expect(sameText("Überweisung", "ÜBERWEISUNG")).toBe(true);
    expect(sameText("ΟΔΟΣ", "οδος")).toBe(true);
    expect(sameText("paid", "payd")).toBe(false);
  });

  it("uses simple folding, like patterns do", () => {
    expect(sameText("ß", "ẞ")).toBe(true);
    expect(sameText("ß", "ss")).toBe(false);
    expect(sameText("\u0131", "i")).toBe(false);
    expect(sameText("İ", "i")).toBe(false);
    expect(sameText("Ǆ", "ǅ")).toBe(true);
  });

  it("agrees with /…/iu patterns", () => {
    fc.assert(
      fc.property(text, text, (a, b) => {
        expect(sameText(a, b)).toBe(patternSame(a, b));
      }),
    );
  });

  // Every code point: seconds, more on a slow machine.
  it("agrees with /…/iu patterns for every code point", () => {
    const wrong: string[] = [];
    for (let code = 0; code <= 0x10ffff; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const char = String.fromCodePoint(code);
      const lower = char.toLowerCase();
      const upper = char.toUpperCase();
      const folded = fold(char);
      if (lower === char && upper === char) {
        if (folded !== char) wrong.push(char);
        continue;
      }
      if (!patternSame(char, folded)) wrong.push(char);
      for (const other of [lower, upper]) {
        if (other !== char && patternSame(char, other)) {
          if (fold(other) !== folded) wrong.push(char);
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it("keeps the length and is idempotent", () => {
    fc.assert(
      fc.property(text, (a) => {
        expect(fold(a).length).toBe(a.length);
        expect(fold(fold(a))).toBe(fold(a));
      }),
    );
  });
});
