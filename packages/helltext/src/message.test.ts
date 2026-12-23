import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  charAt,
  charBefore,
  codePointLength,
  isGapChar,
  isPunctuation,
  isWordEnd,
  isWordStart,
  normalise,
  prepareMessage,
  skipGap,
  words,
} from "./message";

// U+10100 AEGEAN WORD SEPARATOR LINE: punctuation outside the BMP.
const ASTRAL_PUNCTUATION = "\u{10100}";

// Characters that exercise every rule in section 4, so random messages hit
// the interesting cases often.
const tricky = fc.constantFrom(
  "a",
  "Z",
  "7",
  "é",
  "e\u0301",
  "ß",
  "😀",
  " ",
  "  ",
  "\n",
  "\r\n",
  "\t",
  "\u00a0",
  "\u2003",
  "\u0085",
  "\u3000",
  "\ufeff",
  ".",
  ",",
  ":",
  "!",
  "?",
  '"',
  "«",
  "»",
  ")",
  "-",
  "/",
  "+",
  "*",
  "#",
  "@",
  "%",
  "&",
  "'",
  "(",
  "$",
  "€",
  "₹",
  ASTRAL_PUNCTUATION,
);

const message = fc.oneof(
  fc.string({ unit: tricky, maxLength: 40 }),
  fc.string({ unit: "binary", maxLength: 40 }),
  fc.string({ unit: "grapheme", maxLength: 40 }),
);

const normalised = message.map(normalise);

// Code point boundaries of a string, the only positions the engine uses.
function positions(text: string): number[] {
  const all = [0];
  for (const char of text) all.push(all[all.length - 1] + char.length);
  return all;
}

const atPosition = normalised.chain((text) =>
  fc.constantFrom(...positions(text)).map((pos) => ({ text, pos })),
);

describe("normalise (4.1)", () => {
  it("joins every run of whitespace into one space", () => {
    expect(normalise("Paid\n\n$5\t to\u00a0 Jane\r\nDoe")).toBe(
      "Paid $5 to Jane Doe",
    );
  });

  it("counts Unicode White_Space, not JavaScript's \\s", () => {
    expect(normalise("a\u0085b\u3000c\u2028d")).toBe("a b c d");
    expect(normalise("a\ufeffb")).toBe("a\ufeffb");
  });

  it("removes leading and trailing spaces", () => {
    expect(normalise(" \n Paid  ")).toBe("Paid");
    expect(normalise(" \t\n")).toBe("");
  });

  it("converts to NFC", () => {
    expect(normalise("Cafe\u0301")).toBe("Café");
  });

  it("is idempotent", () => {
    fc.assert(
      fc.property(
        message,
        (raw) => normalise(normalise(raw)) === normalise(raw),
      ),
    );
  });

  it("leaves only single, inner U+0020 spaces, in NFC", () => {
    fc.assert(
      fc.property(normalised, (text) => {
        expect(text).not.toMatch(/(?! )\p{White_Space}/u);
        expect(text).not.toMatch(/ {2}|^ | $/);
        expect(text.normalize("NFC")).toBe(text);
      }),
    );
  });

  it("keeps everything that isn't whitespace", () => {
    fc.assert(
      fc.property(message, (raw) => {
        const kept = (s: string) =>
          s.normalize("NFC").replace(/\p{White_Space}/gu, "");
        expect(kept(normalise(raw))).toBe(kept(raw));
      }),
    );
  });
});

describe("prepareMessage (4.1, 17)", () => {
  it("reads messages up to 2,000 characters", () => {
    expect(prepareMessage("a".repeat(2_000))).toBe("a".repeat(2_000));
    expect(prepareMessage("a".repeat(2_001))).toBeNull();
  });

  it("measures after normalising", () => {
    expect(prepareMessage(`  ${"a".repeat(2_000)}\n\n`)).toBe(
      "a".repeat(2_000),
    );
    expect(prepareMessage("e\u0301".repeat(2_000))).toBe("é".repeat(2_000));
  });

  it("counts code points, not UTF-16 units", () => {
    expect(prepareMessage("😀".repeat(2_000))).toBe("😀".repeat(2_000));
    expect(prepareMessage("😀".repeat(2_001))).toBeNull();
    expect(codePointLength("a😀b")).toBe(3);
  });
});

describe("words (4.2)", () => {
  it("splits the spec's example", () => {
    expect(words("Paid. $1,250.00 to ACME, Inc.").map((w) => w.text)).toEqual([
      "Paid",
      "$1,250.00",
      "to",
      "ACME",
      "Inc",
    ]);
  });

  it("gives each word's position", () => {
    expect(words("(Hi), «there»!")).toEqual([
      { text: "Hi", start: 1, end: 3 },
      { text: "there", start: 7, end: 12 },
    ]);
  });

  it("strips punctuation only from the edges", () => {
    expect(words("...it's...")).toEqual([{ text: "it's", start: 3, end: 7 }]);
    // "+" is a math symbol and "$" a currency symbol; "-" and "%" are
    // punctuation.
    expect(words("-5 +5 5% $5").map((w) => w.text)).toEqual([
      "5",
      "+5",
      "5",
      "$5",
    ]);
  });

  it("skips runs that are all punctuation", () => {
    expect(words("a — . b")).toEqual([
      { text: "a", start: 0, end: 1 },
      { text: "b", start: 6, end: 7 },
    ]);
    expect(words("")).toEqual([]);
  });

  it("handles punctuation outside the BMP", () => {
    const text = `${ASTRAL_PUNCTUATION}ab${ASTRAL_PUNCTUATION}`;
    expect(words(text)).toEqual([{ text: "ab", start: 2, end: 4 }]);
  });

  it("finds words that are the message's own, in order", () => {
    fc.assert(
      fc.property(normalised, (text) => {
        let last = 0;
        for (const word of words(text)) {
          expect(word.start).toBeGreaterThanOrEqual(last);
          expect(word.text).toBe(text.slice(word.start, word.end));
          expect(word.text).not.toContain(" ");
          expect(isPunctuation(charAt(word.text, 0))).toBe(false);
          expect(isPunctuation(charBefore(word.text, word.text.length))).toBe(
            false,
          );
          last = word.end;
        }
      }),
    );
  });

  it("loses nothing but spaces and edge punctuation", () => {
    fc.assert(
      fc.property(normalised, (text) => {
        const found = words(text);
        let at = 0;
        for (const between of [...found, { start: text.length, end: 0 }]) {
          for (const char of text.slice(at, between.start)) {
            expect(char === " " || isPunctuation(char)).toBe(true);
          }
          at = between.end;
        }
      }),
    );
  });

  it("starts and ends each word at a word start and a word end", () => {
    fc.assert(
      fc.property(normalised, (text) => {
        for (const word of words(text)) {
          expect(isWordStart(text, word.start)).toBe(true);
          expect(isWordEnd(text, word.end)).toBe(true);
        }
      }),
    );
  });
});

describe("word starts and ends (4.2)", () => {
  const text = "Paid. $1,250.00 to ACME, Inc.";

  it("finds the spec example's word starts", () => {
    const starts = positions(text).filter((pos) => isWordStart(text, pos));
    // Paid, $1, 250, 00, to, ACME, Inc
    expect(starts).toEqual([0, 6, 9, 13, 16, 19, 25]);
  });

  it("finds the spec example's word ends", () => {
    const ends = positions(text).filter((pos) => isWordEnd(text, pos));
    // Paid, $1, 250, 00, to, ACME, Inc
    expect(ends).toEqual([4, 8, 12, 15, 18, 23, 28]);
  });

  it("puts a boundary after a word, not inside it", () => {
    expect(isWordEnd("paid", 4)).toBe(true);
    expect(isWordEnd("paidup", 4)).toBe(false);
    expect(isWordEnd("paid-up", 4)).toBe(true);
    expect(isWordEnd("paid's", 4)).toBe(true);
  });

  it("needs a word character at a start and before an end", () => {
    expect(isWordStart("(Paid", 0)).toBe(false);
    expect(isWordStart("(Paid", 1)).toBe(true);
    expect(isWordStart("", 0)).toBe(false);
    expect(isWordStart("a b", 3)).toBe(false);
    expect(isWordEnd("", 0)).toBe(false);
    expect(isWordEnd("Paid.", 5)).toBe(false);
  });

  it("treats a currency symbol as part of a word", () => {
    expect(isWordStart("$5", 0)).toBe(true);
    expect(isWordStart("$5", 1)).toBe(false);
    expect(isWordEnd("5$", 1)).toBe(false);
  });

  it("reads characters outside the BMP whole", () => {
    expect(isWordStart(`${ASTRAL_PUNCTUATION}a`, 2)).toBe(true);
    expect(isWordEnd(`a${ASTRAL_PUNCTUATION}`, 1)).toBe(true);
    expect(isWordStart("😀a", 2)).toBe(false);
    expect(isWordEnd("a😀", 1)).toBe(false);
  });

  it("follows the definition at every position", () => {
    fc.assert(
      fc.property(atPosition, ({ text, pos }) => {
        const separator = (c: string) => c === " " || isPunctuation(c);
        const at = charAt(text, pos);
        const before = charBefore(text, pos);
        expect(isWordStart(text, pos)).toBe(
          at !== "" && !separator(at) && (pos === 0 || separator(before)),
        );
        expect(isWordEnd(text, pos)).toBe(
          before !== "" &&
            !separator(before) &&
            (pos === text.length || separator(at)),
        );
      }),
    );
  });
});

describe("gaps (4.3)", () => {
  it("skips spaces and separating punctuation", () => {
    expect(skipGap('Paid. , : ; ! ? " ) » to', 4)).toBe(22);
    expect(skipGap("to", 0)).toBe(0);
    expect(skipGap("a. ", 1)).toBe(3);
  });

  it.each(["-", "/", "+", "*", "#", "@", "%", "&", "'", "("])(
    "stops at %s",
    (char) => {
      expect(isGapChar(char)).toBe(false);
      expect(skipGap(`a. ${char}5`, 1)).toBe(3);
    },
  );

  it.each(["$", "€", "£", "¥", "₹", "₦", "₿"])(
    "stops at the currency symbol %s",
    (char) => {
      expect(isGapChar(char)).toBe(false);
      expect(skipGap(`a: ${char}5`, 1)).toBe(3);
    },
  );

  it("skips punctuation outside the BMP whole", () => {
    expect(skipGap(`${ASTRAL_PUNCTUATION} a`, 0)).toBe(3);
  });

  it("stops at the end of the message", () => {
    expect(skipGap("a. ", 3)).toBe(3);
    expect(skipGap("", 0)).toBe(0);
  });

  it("skips exactly the gap characters at the cursor", () => {
    fc.assert(
      fc.property(atPosition, ({ text, pos }) => {
        const end = skipGap(text, pos);
        expect(end).toBeGreaterThanOrEqual(pos);
        for (const char of text.slice(pos, end)) {
          expect(isGapChar(char)).toBe(true);
        }
        const next = charAt(text, end);
        expect(next === "" || !isGapChar(next)).toBe(true);
        expect(skipGap(text, end)).toBe(end);
      }),
    );
  });
});
