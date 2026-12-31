import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { checkPattern } from "./pattern";

const refused = (source: string, flags = "") => {
  const check = checkPattern(source, flags);
  return check.ok ? null : check.message;
};

describe("pattern safety (12.9)", () => {
  it.each([
    ["(a+)+b", "nested unbounded quantifier at `(a+)+`"],
    ["(\\w*\\s?)*", "nested unbounded quantifier at `(\\w*\\s?)*`"],
    ["x(?:a{2,})+", "nested unbounded quantifier at `(?:a{2,})+`"],
    ["((ab)*c)+?", "nested unbounded quantifier at `((ab)*c)+?`"],
    ["(?:(?=a+)b)*", "nested unbounded quantifier at `(?:(?=a+)b)*`"],
    ["(a|ab)*", "overlapping alternatives at `(a|ab)*`"],
    ["(\\d|\\w)+", "overlapping alternatives at `(\\d|\\w)+`"],
    ["(?:(x|xy))+", "overlapping alternatives at `(?:(x|xy))+`"],
    ["(a|b?|c?){1,}", "overlapping alternatives at `(a|b?|c?){1,}`"],
    ["(.|\\s)*", "overlapping alternatives at `(.|\\s)*`"],
    ["(ab|ac)+", "overlapping alternatives at `(ab|ac)+`"],
    ["([a-f]|[e-z])+", "overlapping alternatives at `([a-f]|[e-z])+`"],
    ["([^a]|b)+", "overlapping alternatives at `([^a]|b)+`"],
    ["(\\1|a)+(b)", "overlapping alternatives at `(\\1|a)+`"],
    ["(\\p{L}|é)+", "overlapping alternatives at `(\\p{L}|é)+`", "u"],
  ])("refuses %s", (source, message, flags = "") => {
    expect(refused(source, flags)).toBe(message);
  });

  it.each([
    ["(a+){3}", "nested quantifier at `(a+){3}`"],
    ["(a{1,5})+", "nested quantifier at `(a{1,5})+`"],
    ["(?:\\d{1,3},?)+$", "nested quantifier at `(?:\\d{1,3},?)+`"],
    ["(?:a?a?)+$", "nested quantifier at `(?:a?a?)+`"],
    ["(?:a{0,30}){0,30}$", "nested quantifier at `(?:a{0,30}){0,30}`"],
    [
      "(?<amt>(?:\\d{1,3},?)+\\.\\d{2})",
      "nested quantifier at `(?:\\d{1,3},?)+`",
    ],
    ["(a|a){1,40}$", "overlapping alternatives at `(a|a){1,40}`"],
    ["(?:[\\B]|B)+$", "overlapping alternatives at `(?:[\\B]|B)+`"],
    ["(?:[\\1]|1)+$", "overlapping alternatives at `(?:[\\1]|1)+`"],
  ])("refuses bounded and hidden repeats: %s", (source, message) => {
    expect(refused(source)).toBe(message);
  });

  it("refuses flags inside a pattern", () => {
    expect(refused("(?i:a|A)+$")).toBe("flags inside a pattern at `(?i:`");
    expect(refused("x(?-i:a)")).toBe("flags inside a pattern at `(?-i:`");
  });

  it.each([
    [
      "(?:.*|z)(?:.*|z)(?:.*|z).*=",
      "unbounded quantifiers that can match the same text at `(?:.*|z)(?:.*|z)`",
    ],
    [
      "(?:a|b+)b*",
      "unbounded quantifiers that can match the same text at `(?:a|b+)b*`",
    ],
  ])("refuses repeats inside groups that share text: %s", (source, message) => {
    expect(refused(source)).toBe(message);
  });

  it("lets a group's repeat stand apart when the group ends with a separator", () => {
    expect(refused("(?:a+b)a+")).toBeNull();
  });

  it.each([
    [".*.*=", "unbounded quantifiers that can match the same text at `.*.*`"],
    ["a*a*b", "unbounded quantifiers that can match the same text at `a*a*`"],
    [
      "\\d+,?\\d*\\.\\d+",
      "unbounded quantifiers that can match the same text at `\\d+,?\\d*`",
    ],
    [
      ".*x.*x.*=",
      "unbounded quantifiers that can match the same text at `.*x.*`",
    ],
    [
      "(?<to>.+) on (?<day>.+)",
      "unbounded quantifiers that can match the same text at `.+) on (?<day>.+`",
    ],
  ])("refuses repeats that share text: %s", (source, message) => {
    expect(refused(source)).toBe(message);
  });

  it.each([
    "[^.]*\\bData\\b",
    "\\d+\\.\\d+",
    "a+b+",
    "\\d+ ?- ?\\w+",
    "(?:a.*|b.*)",
    "\\w+\\s+\\d+",
  ])("lets through repeats a separator keeps apart: %s", (source) => {
    expect(refused(source)).toBeNull();
  });

  it("reports the outermost part at fault", () => {
    expect(refused("a((b+)+)+")).toBe(
      "nested unbounded quantifier at `((b+)+)+`",
    );
  });

  it("compares alternatives with the i flag", () => {
    expect(refused("(a|A)+")).toBeNull();
    expect(refused("(a|A)+", "i")).toBe("overlapping alternatives at `(a|A)+`");
    expect(refused("([a-c]|B)+", "i")).toBe(
      "overlapping alternatives at `([a-c]|B)+`",
    );
  });

  it.each([
    "^Payment of £(?<amount>[\\d,]+\\.\\d{2}) to (?<to>.+?) on (?<day>\\d{2}\\/\\d{2}\\/\\d{4})",
    "(?<c>[A-Z0-9]{10}) (?<w>\\w+)",
    "(?<=ref:\\s?)\\w+",
    "(a(?:b|c))+",
    "(a|b)+",
    "(\\d|[a-z])+",
    "(?:x|y)*z",
    "(?:\\s|,)+",
    "[\\w-]+",
    "[\\d.,]+(?:\\s?(?:KES|Ksh))?",
    "\\b(?:Mr|Mrs|Ms)\\.? [A-Z]\\w+",
    "(?:(?:ab)|(?:cd))*",
    "(?<x>a)\\k<x>+",
    "a{2}b{1,}c*?",
  ])("allows %s", (source) => {
    expect(refused(source)).toBeNull();
  });

  it("reads escapes and classes", () => {
    expect(
      refused("(\\x41|\\u0042|\\cA|\\0|\\t|\\n|\\v|\\f|\\r|\\.)+"),
    ).toBeNull();
    expect(refused("(\\x41|A)+")).toBe(
      "overlapping alternatives at `(\\x41|A)+`",
    );
    expect(refused("(\\u{1F600}|😀)+", "u")).toBe(
      "overlapping alternatives at `(\\u{1F600}|😀)+`",
    );
    expect(refused("(\\D|\\W|\\S)+")).toBe(
      "overlapping alternatives at `(\\D|\\W|\\S)+`",
    );
    expect(refused("([\\b]|\\x08)+")).toBe(
      "overlapping alternatives at `([\\b]|\\x08)+`",
    );
    expect(refused("([a\\-z]|b)+")).toBeNull();
    expect(refused("([a\\-z]|-)+", "u")).toBe(
      "overlapping alternatives at `([a\\-z]|-)+`",
    );
    expect(refused("([\\d-z]|-)+")).toBe(
      "overlapping alternatives at `([\\d-z]|-)+`",
    );
    expect(refused("([a-\\d]|-)+")).toBe(
      "overlapping alternatives at `([a-\\d]|-)+`",
    );
    expect(refused("(\\P{L}|a)+", "u")).toBeNull();
    expect(refused("(.|\\n)+")).toBeNull();
    expect(refused("(.|\\n)+", "s")).toBe(
      "overlapping alternatives at `(.|\\n)+`",
    );
    expect(refused("(^a|\\bb|$c|\\Bd)+")).toBeNull();
    expect(refused("(a{|b)+")).toBeNull();
  });

  it("reads Unicode properties quickly", () => {
    const names = [
      "L",
      "Lu",
      "Ll",
      "Lt",
      "Lm",
      "Lo",
      "M",
      "Mn",
      "Mc",
      "N",
      "Nd",
      "Nl",
      "No",
      "P",
      "Pd",
      "Ps",
      "S",
      "Sm",
      "Sc",
      "Z",
    ];
    const started = Date.now();
    for (const name of names) expect(refused(`\\p{${name}}+`, "u")).toBeNull();
    expect(Date.now() - started).toBeLessThan(400);
    expect(refused("(\\p{Lu}|\\p{Ll})+", "u")).toBeNull();
    expect(refused("(\\p{Lu}|[A-Z])+", "u")).toBe(
      "overlapping alternatives at `(\\p{Lu}|[A-Z])+`",
    );
  });

  it("widens a negated class that holds what it can't read exactly", () => {
    expect(refused("([^\\p{L}]|😀)+", "u")).toBe(
      "overlapping alternatives at `([^\\p{L}]|😀)+`",
    );
    expect(refused("([^\\B]|x)+")).toBe(
      "overlapping alternatives at `([^\\B]|x)+`",
    );
  });

  it("reports invalid patterns", () => {
    expect(refused("(a")).toBe("invalid pattern: Unterminated group");
    expect(refused("a**")).toBe("invalid pattern: Nothing to repeat");
    expect(refused("\\p{Nope}", "u")).toMatch(/^invalid pattern: /);
  });

  it("refuses patterns over 1,000 characters", () => {
    expect(refused("a".repeat(1_000))).toBeNull();
    expect(refused("😀".repeat(1_000), "u")).toBeNull();
    expect(refused("a".repeat(1_001))).toBe(
      "pattern is longer than 1,000 characters",
    );
  });

  it("lists named groups in order", () => {
    expect(checkPattern("(?<a>x)(y)(?:(?<b>z)|(?<c>w))", "")).toEqual({
      ok: true,
      groups: ["a", "b", "c"],
    });
  });

  it("refuses every unbounded repeat of an unbounded repeat", () => {
    const atom = fc.constantFrom("a", "\\d", "[xyz]", ".", "(?:ab)");
    const unbounded = fc.constantFrom("*", "+", "{1,}", "{0,}", "+?");
    fc.assert(
      fc.property(atom, unbounded, unbounded, (a, inner, outer) => {
        expect(refused(`(${a}${inner})${outer}`)).toMatch(
          /^nested unbounded quantifier/,
        );
      }),
    );
  });

  it("never throws, and allows only patterns JavaScript accepts", () => {
    const piece = fc.constantFrom(
      "a",
      "b",
      "\\",
      "(",
      ")",
      "(?:",
      "(?<n>",
      "(?=",
      "(?<!",
      "[",
      "]",
      "^",
      "-",
      "|",
      "*",
      "+",
      "?",
      "{2}",
      "{1,}",
      "\\d",
      "\\w",
      "\\p{L}",
      "\\1",
      "\\k<n>",
      ".",
      "$",
    );
    fc.assert(
      fc.property(
        fc.array(piece, { maxLength: 12 }).map((p) => p.join("")),
        fc.constantFrom("", "i", "u", "su"),
        (source, flags) => {
          const check = checkPattern(source, flags);
          if (check.ok) expect(() => new RegExp(source, flags)).not.toThrow();
        },
      ),
    );
  });
});
