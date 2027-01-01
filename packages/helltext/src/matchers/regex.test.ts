import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { PatternTooSlow, Regex } from "./regex";

const plenty = () => ({ steps: 10_000_000 });

// What JavaScript's own RegExp finds: the match and every group, or null.
function native(source: string, flags: string, text: string, sticky: boolean) {
  const re = new RegExp(source, `${flags}${sticky ? "y" : "g"}`);
  const found = re.exec(text);
  return found
    ? { index: found.index, groups: [...found].map((g) => g ?? null) }
    : null;
}

function ours(source: string, flags: string, text: string, sticky: boolean) {
  const re = new Regex(source, flags);
  const found = sticky
    ? re.matchAt(text, 0, plenty())
    : re.search(text, 0, plenty());
  if (!found) return null;
  const groups: (string | null)[] = [];
  for (let i = 0; i <= re.groupCount; i++) {
    const [from, to] = [found.slots[i * 2], found.slots[i * 2 + 1]];
    groups.push(from === -1 || to === -1 ? null : text.slice(from, to));
  }
  return { index: found.index, groups };
}

function same(source: string, flags: string, text: string) {
  for (const sticky of [true, false]) {
    expect(ours(source, flags, text, sticky), `${source} ${sticky}`).toEqual(
      native(source, flags, text, sticky),
    );
  }
}

describe("the counting matcher", () => {
  it.each([
    ["(a+)(b*)c", "", "xaabbc"],
    ["(?<x>\\d+)-\\k<x>", "", "12-12 3-4"],
    ["(a)|(b)", "", "b"],
    ["(?:(a)|b)+", "", "ab"],
    ["(a*)+", "", "b"],
    ["(a|ab)(c|bcd)(d*)", "", "abcd"],
    ["(?<=(\\d+))x", "", "123x"],
    ["(?<=\\$(\\d)(\\d))y", "", "$12y"],
    ["(?<!a)b", "", "ab cb"],
    ["(?=(a+))a*b\\1", "", "baaabac"],
    ["(?!(a))\\1b", "", "b"],
    ["(.)\\1", "i", "aA"],
    ["\\bfoo\\B", "", "a foox"],
    ["^\\w+$", "iu", "ſK"],
    ["[^a-c]+", "i", "ABCdef"],
    ["\\p{Lu}+", "u", "abÉCOLE"],
    ["😀+", "u", "x😀😀"],
    [".", "", "😀"],
    [".", "u", "😀"],
    [".+", "s", "a\nb"],
    ["\\u{1F600}", "u", "😀"],
    ["\\ud83d\\ude00", "u", "😀"],
    ["\\x41\\u0042\\cJ\\0", "", "AB\n\0"],
    ["\\12\\8(a)\\1", "", "\n8aa"],
    ["\\c1", "", "\\c1"],
    ["a{,2}", "", "a{,2}"],
    ["]}", "", "]}"],
    ["\\k", "", "k"],
    ["[\\b\\B\\1]+", "", "\bB\u0001"],
    ["(?:a{2,3}?)(a*)", "", "aaaaa"],
    ["(a){0}b", "", "ab"],
    ["(?:){3}x", "", "x"],
    ["(?=a)*b", "", "b"],
    ["(?<a>x)|(?<a>y)", "", "y"],
    ["(?:(?<a>x)|(?<a>y))\\k<a>", "", "yy"],
    ["(?<=(a\\1))b", "", "ab"],
    ["(?<=(?<n>a\\k<n>))b", "", "ab"],
    ["(?<=((?=\\1)a))", "iu", "ab 500"],
    ["(?<=(\\1a)\\1)b", "i", "aab"],
  ])("matches %s with %s like JavaScript", (source, flags, text) => {
    same(source, flags, text);
  });

  it("matches like JavaScript on any pattern", () => {
    const piece = fc.constantFrom(
      "a",
      "b",
      ".",
      "\\d",
      "\\w",
      "[ab]",
      "[^a]",
      "(",
      "(?:",
      ".*",
      ".+?",
      "(?<n>",
      "(?=",
      "(?!",
      "(?<=",
      "(?<!",
      ")",
      "|",
      "*",
      "+",
      "?",
      "*?",
      "{2}",
      "{1,3}",
      "{0,}",
      "^",
      "$",
      "\\b",
      "\\B",
      "\\1",
      "\\k<n>",
    );
    fc.assert(
      fc.property(
        fc.array(piece, { maxLength: 10 }).map((p) => p.join("")),
        fc.constantFrom("", "i", "u", "s"),
        fc.stringMatching(/^[abAB1 .]{0,8}$/),
        (source, flags, text) => {
          try {
            new RegExp(source, flags);
          } catch {
            return;
          }
          same(source, flags, text);
        },
      ),
      { numRuns: 3_000 },
    );
  });

  it.each([
    ["(?:\\d{1,3},?)+$", "1".repeat(32) + "x"],
    ["(?:a?a?)+$", "a".repeat(40) + "b"],
    ["(?:a{0,30}){0,30}$", "a".repeat(40) + "b"],
    ["(?:.*|z)(?:.*|z)(?:.*|z).*=", "a".repeat(600)],
    ["(a|a){1,40}$", "a".repeat(40) + "b"],
    ["(?:a|A)+$", "a".repeat(40) + "b", "i"],
    ["(?:[\\B]|B)+$", "B".repeat(40) + "b"],
  ])("stops %s at its limit", (source, text, flags = "") => {
    const started = Date.now();
    expect(() =>
      new Regex(source, flags).search(text, 0, { steps: 1_000_000 }),
    ).toThrow(PatternTooSlow);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it.each([
    [
      "(.+) paid to",
      "Received 500 from Ann on 3/1. ",
      "Sent 500 to Ann. Ann paid to you",
    ],
    [
      "(.*) has been credited",
      "Your account was debited. ",
      "KES 500 has been credited",
    ],
    ["(a|b)*c", "ab", "abbac"],
    ["(?<who>[a-z ]+)x", "ab ", "ab abx"],
  ])("searches %s through long text in few steps", (source, filler, hit) => {
    const text = filler.repeat(2_000 / filler.length + 1).slice(0, 2_000);
    const budget = { steps: 1_000_000 };
    expect(new Regex(source, "").search(text, 0, budget)).toBeNull();
    expect(1_000_000 - budget.steps).toBeLessThan(50_000);
    same(source, "", text);
    same(source, "", text + hit);
    same(source, "", hit + text);
  });

  it("tries every start when a back-reference reads the leading run", () => {
    same("(a+)b\\1", "", "aaabaa");
    same("(?:(a)|b)*c\\1", "", "abbac");
  });

  it("shares one limit between searches", () => {
    const budget = { steps: 100 };
    const re = new Regex(".a", "");
    expect(re.search("bbbbbbbbba", 0, budget)?.index).toBe(8);
    expect(budget.steps).toBeLessThan(100);
    expect(() => re.search("b".repeat(200), 0, budget)).toThrow(PatternTooSlow);
  });
});
