import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { read, valueOf } from "../testing/host";
import { withinOneEdit } from "./words";

const textOf = (source: string, message: string, at?: number) => {
  const value = valueOf(source, message, { at });
  return value?.type === "text" ? value.text : value;
};

describe('words: "…" (12.1)', () => {
  it("matches words in order with any gap between, keeping their case", () => {
    // 20.5: expect "sent to" at `sent  To Ann` matches `sent  To`.
    expect(read('"sent to"', "sent  To Ann")).toMatchObject({
      match: { value: { type: "text", text: "sent To" } },
      rest: " Ann",
    });
    expect(textOf('"payment received"', "Payment, RECEIVED: 5")).toBe(
      "Payment, RECEIVED",
    );
  });

  it("needs each word to end at a word end", () => {
    // 20.5: expect "paid" at `paidup` fails.
    expect(read('"paid"', "paidup")).toBeNull();
    expect(textOf('"paid"', "paid-up")).toBe("paid");
    expect(textOf('"paid"', "paid.")).toBe("paid");
    expect(read('"sent to"', "sent today")).toBeNull();
  });

  it("starts at a word start, after the gap", () => {
    expect(textOf('"to"', ", to Ann")).toBe("to");
    expect(read('"to"', "into", { at: 2 })).toBeNull();
    expect(read('"to"', "$to")).toBeNull();
  });

  it("stops gaps at kept characters", () => {
    expect(read('"sent to"', "sent - to")).toBeNull();
    expect(textOf('"m-pesa"', "M-PESA balance")).toBe("M-PESA");
  });

  it("compares with simple case folding", () => {
    expect(textOf('"straße"', "STRAẞE")).toBe("STRAẞE");
    expect(read('"straße"', "STRASSE")).toBeNull();
    expect(textOf('"überweisung"', "ÜBERWEISUNG eingegangen")).toBe(
      "ÜBERWEISUNG",
    );
  });

  it("matches with any change of case", () => {
    // Not ß: its uppercase is SS, a different word under simple folding.
    const word = fc.stringMatching(/^[a-zA-Zäöü]{1,10}$/);
    fc.assert(
      fc.property(fc.array(word, { minLength: 1, maxLength: 4 }), (words) => {
        const message = words
          .map((w, i) => (i % 2 ? w.toUpperCase() : w))
          .join(" ");
        const wanted = words.join(" ").toLowerCase();
        expect(read(JSON.stringify(wanted), message)?.rest).toBe("");
      }),
    );
  });
});

describe('words: ~"…" (12.1)', () => {
  it.each([
    ["Confirmed", "no edit"],
    ["Confirmedd", "a letter added"],
    ["Confirmd", "a letter removed"],
    ["Confirmad", "a letter changed"],
    ["Confimred", "two letters swapped"],
  ])("allows one edit: %s (%s)", (message) => {
    expect(read('~"confirmed"', message)?.rest).toBe("");
  });

  it("allows no more than one edit", () => {
    expect(read('~"confirmed"', "Cnofimred")).toBeNull();
    expect(read('~"confirmed"', "Confirm")).toBeNull();
  });

  it("allows edits only in words of five or more letters", () => {
    expect(read('~"sent to"', "snet to")).toBeNull();
    expect(textOf('~"payment sent"', "paymnet sent")).toBe("paymnet sent");
    expect(textOf('~"balance"', "balances")).toBe("balances");
  });

  it("prefers the exact word and keeps the message's text", () => {
    expect(read('~"confirmed"', "Confirmed. Ksh")).toMatchObject({
      match: { value: { text: "Confirmed" } },
      rest: ". Ksh",
    });
  });

  it("doesn't count a space as an edit", () => {
    expect(read('~"confirmed"', "Confirme d")?.rest).toBe(" d");
    expect(read('~"confirmed"', "Confir med")).toBeNull();
  });

  it("matches every single edit of a long word", () => {
    const edits = fc
      .tuple(
        fc.stringMatching(/^[a-z]{5,12}$/),
        fc.nat(),
        fc.constantFrom("add", "remove", "change", "swap"),
        fc.constantFrom("q", "z", "e"),
      )
      .map(([word, at, edit, letter]) => {
        const i = at % word.length;
        const chars = [...word];
        if (edit === "add") chars.splice(i, 0, letter);
        if (edit === "remove") chars.splice(i, 1);
        if (edit === "change") chars[i] = letter;
        if (edit === "swap" && i + 1 < chars.length) {
          [chars[i], chars[i + 1]] = [chars[i + 1], chars[i]];
        }
        return { word, message: chars.join("") };
      });
    fc.assert(
      fc.property(edits, ({ word, message }) => {
        expect(read(`~"${word}"`, `${message} next`)?.rest).toBe(" next");
      }),
    );
  });
});

// Optimal string alignment distance, written the slow, obvious way.
function distance(a: string[], b: string[]): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) =>
      i === 0 ? j : j === 0 ? i : 0,
    ),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

describe("withinOneEdit", () => {
  it("agrees with the edit distance", () => {
    const word = fc.array(fc.constantFrom("a", "b", "c"), { maxLength: 6 });
    fc.assert(
      fc.property(word, word, (a, b) => {
        expect(withinOneEdit(a, b)).toBe(distance(a, b) <= 1);
      }),
      { numRuns: Number(process.env.FUZZ_RUNS ?? 2_000) },
    );
  });
});

describe("word and words (12.8)", () => {
  it("matches one word, without edge punctuation", () => {
    expect(read("word", "(Hello), world")).toMatchObject({
      match: { start: 0, value: { text: "Hello" } },
      rest: "), world",
    });
    expect(textOf("word", "Paid.Bob")).toBe("Paid.Bob");
    expect(read("word", "")).toBeNull();
    expect(read("word", "...")).toBeNull();
  });

  it("matches exactly N words", () => {
    expect(read("words(2)", "Paul Smith 0711")).toMatchObject({
      match: { value: { text: "Paul Smith" } },
      rest: " 0711",
    });
    expect(read("words(3)", "Paul Smith")).toBeNull();
  });

  it("matches as many as there are, from N to M", () => {
    expect(textOf("words(1..3)", "Ann Mary")).toBe("Ann Mary");
    expect(textOf("words(1..3)", "a b c d")).toBe("a b c");
    expect(textOf("words(2..3)", "Ann, Mary - Jane")).toBe("Ann, Mary - Jane");
  });
});
