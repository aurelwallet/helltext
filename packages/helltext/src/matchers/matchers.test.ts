import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { matchAt, searchPattern } from ".";
import { normalise } from "../message";
import { contextOf, matcherOf, read, valueOf } from "../testing/host";

const textOf = (source: string, message: string) => {
  const value = valueOf(source, message);
  return value?.type === "text" ? value.text : value;
};

const phoneOf = (source: string, message: string, defaults?: string[]) => {
  const value = valueOf(source, message, { defaults });
  return value?.type === "phone" ? value.phone : value;
};

const KENYA = ['phones country "254" trunk "0"'];

describe("code (12.2)", () => {
  it("reads a run of letters and digits at a word start", () => {
    expect(read("code", "UJ00000001 Confirmed")).toMatchObject({
      match: { value: { text: "UJ00000001" } },
      rest: " Confirmed",
    });
    expect(textOf("code", "ABC-123")).toBe("ABC");
    expect(textOf("code", "Ünïcødé")).toBe("Ünïcødé");
    expect(read("code", "$5")).toBeNull();
    expect(read("code", "a".repeat(41))).toBeNull();
    expect(read("code", "ab", { at: 1 })).toBeNull();
  });

  it.each([
    ["code(length 10, caps)", "UJ00000001", true],
    ["code(length 10, caps)", "uj00000001", false],
    ["code(length 10, caps)", "UJ0000000", false],
    ["code(length 8..10)", "UJ000000", true],
    ["code(letters)", "ABC", true],
    ["code(letters)", "AB1", false],
    ["code(digits)", "123", true],
    ["code(digits)", "12a", false],
    ["code(mixed)", "a1", true],
    ["code(mixed)", "aa", false],
    ["code(mixed)", "11", false],
    ["code(ascii)", "abc1", true],
    ["code(ascii)", "äbc1", false],
    ["code(caps)", "ÄBC", true],
    ["code(caps)", "Äbc", false],
  ])("%s on %s: %s", (source, message, matches) => {
    expect(read(source, message) !== null).toBe(matches);
  });
});

describe("phone (12.7)", () => {
  // 20.1: every way the number is written.
  it.each([
    ["0700000002", "0700000002"],
    ["0700 000 002", "0700000002"],
    ["+254700000002", "+254700000002"],
    ["0700***002", "0700***002"],
    ["0700xxx002", "0700xxx002"],
    ["0700•••002", "0700•••002"],
  ])("reads %s", (message, phone) => {
    expect(phoneOf("phone", `${message} on 2/10/26`, KENYA)).toBe(phone);
  });

  it("reads the rows of 20.5", () => {
    expect(phoneOf("phone", "+1 (555) 010-9999")).toBe("+15550109999");
    expect(read("phone", "0700000002")).toBeNull();
  });

  it("reads international numbers", () => {
    expect(phoneOf("phone", "0044 7911 123456")).toBe("00447911123456");
    expect(phoneOf("phone", "+44.7911.123.456")).toBe("+447911123456");
    expect(read("phone", "+1234567")).toBeNull();
    expect(phoneOf("phone", "+12345678")).toBe("+12345678");
    expect(read("phone", "+1234567890123456")).toBeNull();
    expect(read("phone", "+ 254700000002")).toBeNull();
  });

  it("reads national numbers with the country option", () => {
    expect(phoneOf('phone(country "44" trunk "0")', "07911 123456")).toBe(
      "07911123456",
    );
    expect(read('phone(country "44" trunk "0")', "0791112")).toBeNull();
    expect(phoneOf('phone(country "44" trunk "0")', "07911123")).toBe(
      "07911123",
    );
  });

  it("checks brackets", () => {
    expect(phoneOf("phone", "+1 (555) 010-9999")).toBe("+15550109999");
    expect(read("phone", "+1 (555 010")).toBeNull();
    expect(read("phone", "+44 7911 123456) x")?.rest).toBe(") x");
    expect(read("phone", "+1 (555 (010) 9999")).toBeNull();
  });

  it("stops at a separator that isn't followed by digits", () => {
    expect(read("phone", "0700000002 on", { defaults: KENYA })?.rest).toBe(
      " on",
    );
    expect(read("phone", "0700000002.", { defaults: KENYA })?.rest).toBe(".");
    expect(read("phone", "0700000002y", { defaults: KENYA })).toBeNull();
    expect(read("phone", "0700000002-", { defaults: KENYA })?.rest).toBe("-");
  });

  it("checks masks", () => {
    expect(read("phone", "07***00002", { defaults: KENYA })).toBeNull();
    expect(read("phone", "071*******", { defaults: KENYA })).toBeNull();
    expect(phoneOf("phone", "0700 *** 002", KENYA)).toBe("0700***002");
    expect(read("phone", "0700 xxx 002", { defaults: KENYA })).toBeNull();
  });

  it("checks digits", () => {
    expect(phoneOf("phone(digits 10)", "0700000002", KENYA)).toBe("0700000002");
    expect(
      read("phone(digits 11..12)", "0700000002", { defaults: KENYA }),
    ).toBeNull();
  });

  it("reads back any number, however it's grouped", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[1-9]\d{7,14}$/),
        fc.array(fc.constantFrom(" ", "-", "."), { maxLength: 4 }),
        fc.array(fc.nat(), { maxLength: 4 }),
        (digits, seps, cuts) => {
          const chars = [...digits];
          cuts.forEach((cut, i) => {
            const at = 1 + (cut % (chars.length - 1));
            if (/\d/.test(chars[at - 1].slice(-1)))
              chars[at - 1] += seps[i] ?? " ";
          });
          expect(phoneOf("phone", `+${chars.join("")} next`)).toBe(
            `+${digits}`,
          );
        },
      ),
    );
  });
});

describe("pattern (12.9)", () => {
  it("matches at the cursor, giving group 1 or the whole match", () => {
    expect(read("/A\\/C\\s+(XX\\d{4})/i", "a/c  xx1234 ok")).toMatchObject({
      match: { value: { text: "xx1234" } },
      rest: " ok",
    });
    expect(textOf("/\\d+/", "123abc")).toBe("123");
    expect(read("/\\d+/", "abc123")).toBeNull();
  });

  it("reads named groups, with null for those that took no part", () => {
    // 20.5 rows for capture /…/.
    expect(
      read("/(?<c>[A-Z0-9]{10}) (?<w>\\w+)/", "UJ00000001 Confirmed.")?.match
        .groups,
    ).toEqual({
      c: "UJ00000001",
      w: "Confirmed",
    });
    expect(read("/(?<c>X)?(?<d>\\d+)/", "42")?.match).toMatchObject({
      value: null,
      groups: { c: null, d: "42" },
    });
  });

  it("treats the cursor as ^ and the end of the message as $", () => {
    expect(read("/^\\d+$/", "Paid 42", { at: 4 })?.match).toMatchObject({
      start: 5,
      end: 7,
    });
    expect(read("/^\\d+$/", "42 Paid")).toBeNull();
  });

  it("searches from a position, anywhere", () => {
    // 20.5: find /(?<=ref:\s?)\w+/i moves past FT26ABC.
    const { matcher } = matcherOf("/(?<=ref:\\s?)\\w+/i");
    const ctx = contextOf("paid. Your Ref: FT26ABC");
    const pattern = "pattern" in matcher ? matcher.pattern : null;
    expect(searchPattern(ctx, 0, pattern!)).toMatchObject({
      start: 16,
      end: 23,
      value: { text: "FT26ABC" },
    });
    expect(searchPattern(ctx, 17, pattern!)).toBeNull();
    expect(
      searchPattern(contextOf("a b"), 0, { source: "\\d", flags: "" }),
    ).toBeNull();
  });
});

describe("end (12.10)", () => {
  it("matches only when nothing but gap characters remain", () => {
    expect(read("end", "")).toMatchObject({ match: { value: null }, rest: "" });
    expect(read("end", "Paid.", { at: 4 })).toMatchObject({
      match: { start: 4, end: 5 },
    });
    expect(read("end", "Paid. ok", { at: 4 })).toBeNull();
    expect(read("end", "Paid -", { at: 4 })).toBeNull();
  });
});

describe("every matcher", () => {
  const sources = [
    '"sent to"',
    '~"confirmed"',
    "code",
    "number(signed)",
    "money(signed)",
    "date(year optional)",
    "time(zone)",
    "phone",
    "word",
    "words(1..3)",
    "/\\w+/",
    "end",
  ];
  const defaults = ['currency "KES"', 'phones country "254" trunk "0"'];
  const matchers = sources.map((source) => matcherOf(source, defaults));
  const pieces = fc.constantFrom(
    "UJ00000001",
    "Confirmed",
    "Ksh",
    "70.00",
    "1,234",
    "(",
    ")",
    "-",
    "+",
    "$",
    "€",
    "2/10/26",
    "Oct",
    "3rd",
    "8:14",
    "PM",
    "GMT+3",
    "0711",
    "565",
    "806",
    "***",
    "sent",
    "to",
    ".",
    ",",
    " ",
    "  ",
    "ß",
    "😀",
  );
  const message = fc.oneof(
    fc.array(pieces, { maxLength: 12 }).map((p) => normalise(p.join(""))),
    fc.string({ unit: "grapheme", maxLength: 30 }).map(normalise),
  );

  it("never throws, and matches only forward from where it starts", () => {
    fc.assert(
      fc.property(message, fc.nat(), (text, seed) => {
        const positions = [
          0,
          ...[...text].map((_, i) => [...text].slice(0, i + 1).join("").length),
        ];
        const pos = positions[seed % positions.length];
        for (const { matcher, defaults: d } of matchers) {
          const ctx = contextOf(text, d, { year: 2026, month: 10, day: 3 });
          const match = matchAt(matcher, ctx, pos);
          if (!match) continue;
          expect(match.start).toBe(pos);
          expect(match.end).toBeGreaterThanOrEqual(pos);
          expect(match.end).toBeLessThanOrEqual(text.length);
        }
      }),
      { numRuns: Number(process.env.FUZZ_RUNS ?? 300) },
    );
  });
});
