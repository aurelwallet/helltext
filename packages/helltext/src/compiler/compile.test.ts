import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { CompiledFile, Step } from "../compiled";
import { load } from "../runner/load";
import { compile, formatError } from "./compile";

const source = (...lines: string[]) => lines.join("\n");

function compiled(...lines: string[]): CompiledFile {
  const result = compile(source(...lines));
  if (!result.ok) throw new Error(result.errors.map(formatError).join("\n"));
  return result.file;
}

function errors(...lines: string[]): string[] {
  const result = compile(source(...lines));
  if (result.ok) throw new Error("compiled without errors");
  return result.errors.map((e) => `${e.line}:${e.column} ${e.message}`);
}

// A file with one recipe holding these lines, indented for it.
const recipe = (...lines: string[]) => [
  "language 1",
  "recipe r",
  ...lines.map((line) => `  ${line}`),
];

function steps(...lines: string[]): Step[] {
  return compiled(...recipe(...lines)).recipes[0].steps;
}

function stepErrors(...lines: string[]): string[] {
  return errors(...recipe(...lines));
}

describe("files (5)", () => {
  it("compiles a minimal file", () => {
    expect(compiled("language 1", "recipe r", "  expect end")).toEqual({
      language: 1,
      defaults: {},
      defines: {},
      recipes: [
        {
          name: "r",
          line: 2,
          status: "supported",
          when: [],
          steps: [{ line: 3, op: "expect", match: [{ end: true }] }],
          output: {},
        },
      ],
    });
  });

  it("compiles section 20.2 to the compiled form", () => {
    const spec = readFileSync(join(__dirname, "../../SPEC.md"), "utf8");
    const block = /### 20\.2[\s\S]*?```\n([\s\S]*?)```/.exec(spec)![1];
    expect(compile(block)).toEqual({
      ok: true,
      file: {
        language: 2,
        defaults: {
          currency: "USD",
          timezone: "America/New_York",
          dates: "month-first",
        },
        defines: {},
        recipes: [
          {
            name: "card_payment",
            line: 8,
            status: "supported",
            when: [{ contains: [{ words: ["card", "ending"] }] }],
            steps: [
              { line: 10, op: "find", match: [{ words: ["spent"] }] },
              {
                line: 11,
                op: "capture",
                name: "amount",
                match: [{ money: { mark: "required" } }],
              },
              { line: 12, op: "expect", match: [{ words: ["at"] }] },
              {
                line: 13,
                op: "capture",
                name: "merchant",
                until: [{ words: ["on"] }],
              },
              { line: 14, op: "expect", match: [{ words: ["on"] }] },
              { line: 15, op: "capture", name: "day", match: [{ date: {} }] },
              { line: 16, op: "expect", match: [{ words: ["at"] }] },
              { line: 17, op: "capture", name: "clock", match: [{ time: {} }] },
            ],
            output: {
              type: { line: 19, value: { value: "debit" } },
              amount: { line: 20, value: { var: "amount" } },
              payee: {
                line: 21,
                value: { call: "name", args: [{ var: "merchant" }] },
              },
              occurredAt: {
                line: 22,
                value: {
                  call: "datetime",
                  args: [{ var: "day" }, { var: "clock" }],
                },
              },
            },
          },
        ],
      },
    });
  });

  it("compiles every complete recipe file in the spec", () => {
    const spec = readFileSync(join(__dirname, "../../SPEC.md"), "utf8");
    const blocks = [...spec.matchAll(/```\n(language \d\n[\s\S]*?)```/g)]
      .map((m) => m[1])
      .filter((block) => !block.includes("…"));
    expect(blocks).toHaveLength(5);
    for (const block of blocks) {
      const result = compile(block);
      expect(result.ok ? [] : result.errors.map(formatError)).toEqual([]);
    }
  });

  it("formats errors", () => {
    expect(
      formatError({ line: 3, column: 9, message: "expected a matcher" }),
    ).toBe("line 3, column 9: expected a matcher");
  });

  it("needs the language line first", () => {
    expect(errors("recipe r", "  expect end")).toEqual([
      "1:1 a recipe file starts with its language: language 2",
    ]);
    expect(errors("")).toEqual([
      "1:1 a recipe file starts with its language: language 2",
    ]);
    expect(errors("language 3", "recipe r", "  expect end")).toEqual([
      "1:10 this file needs language 3; this engine reads up to language 2",
    ]);
    expect(errors("language 0", "recipe r", "  expect end")).toEqual([
      "1:10 the language version is a whole number, like 1",
    ]);
    expect(errors("language 1.5", "recipe r", "  expect end")).toEqual([
      "1:10 the language version is a whole number, like 1",
    ]);
    expect(errors("language", "recipe r", "  expect end")).toEqual([
      "1:9 expected the language version, found the end of the line",
    ]);
    expect(errors("language 1", "language 1", "recipe r", "  x")).toEqual([
      "2:1 the language line comes once, at the top",
      '4:3 expected a step (expect, find, capture, skip, optional, either, check, let, use), found "x"',
    ]);
  });

  it("keeps defaults, defines and recipes in order", () => {
    expect(
      errors(
        "language 1",
        "define d",
        "  expect end",
        "defaults",
        "recipe r",
        "  use d",
        "define e",
        "  expect end",
        "defaults",
      ),
    ).toEqual([
      "4:1 defaults come once, before any define or recipe",
      "7:1 define blocks come before the recipes",
      "9:1 defaults come once, before any define or recipe",
    ]);
  });

  it("needs a recipe, and refuses anything else at the top", () => {
    expect(errors("language 1")).toEqual([
      "1:1 a recipe file needs at least one recipe",
    ]);
    expect(errors("language 1", "expect end", "recipe r")).toEqual([
      '2:1 expected defaults, define or recipe, found "expect"',
    ]);
    expect(errors("language 1", '"x"', "recipe r")).toEqual([
      '2:1 expected defaults, define or recipe, found the string "x"',
    ]);
  });

  it("skips blank lines and comments, and reads any line ending", () => {
    const file =
      "﻿language 1\r\n\r\n# hi\r  # indented comment\nrecipe r\n  expect end # done\n";
    expect(compile(file)).toMatchObject({
      ok: true,
      file: { recipes: [{ line: 5, steps: [{ line: 6 }] }] },
    });
  });

  it("reports every line that can't be read", () => {
    expect(
      errors(
        "language 1",
        "recipe r",
        '  expect "a',
        "  find",
        "  capture x = money(nope)",
        "  check 1 +",
      ),
    ).toEqual([
      "3:10 unterminated string",
      "4:7 expected a matcher, found the end of the line",
      '5:21 unknown option "nope" for money: use currency, mark, marks, format, signed, negative',
      "6:12 expected a value, found the end of the line",
    ]);
  });
});

describe("indentation (7)", () => {
  it("refuses tabs and odd indents", () => {
    expect(errors("language 1", "recipe r", "\texpect end")).toEqual([
      "3:1 tabs aren't allowed: indent with two spaces",
    ]);
    expect(errors("language 1", "recipe r", "  \texpect end")).toEqual([
      "3:3 tabs aren't allowed: indent with two spaces",
    ]);
    expect(errors("language 1", "recipe r", "   expect end")).toEqual([
      "3:1 indent by two spaces a level",
    ]);
  });

  it("refuses lines indented too far", () => {
    expect(errors(" ", "  language 1", "recipe r", "  expect end")).toEqual([
      "2:1 this line shouldn't be indented",
    ]);
    expect(errors("language 1", "recipe r", "    expect end")).toEqual([
      "3:1 indented too far: one level (two spaces) more than the line above",
    ]);
  });

  it("refuses blocks under lines that don't open one", () => {
    expect(stepErrors("expect end", "  expect end")).toEqual([
      "4:1 unexpected indented block",
    ]);
    expect(
      errors("language 1", "language 1", "  x", "recipe r", "  expect end"),
    ).toEqual(["2:1 the language line comes once, at the top"]);
  });
});

describe("defaults (6)", () => {
  const defaults = (...lines: string[]) =>
    compiled(
      "language 1",
      "defaults",
      ...lines.map((l) => `  ${l}`),
      "recipe r",
    ).defaults;
  const defaultErrors = (...lines: string[]) =>
    errors("language 1", "defaults", ...lines.map((l) => `  ${l}`), "recipe r");

  it("reads every default", () => {
    expect(
      defaults(
        'currency "EUR"',
        'timezone "Europe/Berlin"',
        "dates month-first",
        'numbers "1.234,56"',
        'months "jan/januar" "feb" "mär/märz" "apr" "mai" "jun" "jul" "aug" "sep" "okt." "nov" "dez"',
        'weekdays "mon" "tue" "wed" "thu" "fri" "sat" "sun"',
        'meridiem "am/a.m." "pm/p.m."',
        'phones country "44" trunk "0"',
        "pivot 1970",
      ),
    ).toEqual({
      currency: "EUR",
      timezone: "Europe/Berlin",
      dates: "month-first",
      numbers: "1.234,56",
      months: [
        ["jan", "januar"],
        ["feb"],
        ["mär", "märz"],
        ["apr"],
        ["mai"],
        ["jun"],
        ["jul"],
        ["aug"],
        ["sep"],
        ["okt"],
        ["nov"],
        ["dez"],
      ],
      weekdays: [["mon"], ["tue"], ["wed"], ["thu"], ["fri"], ["sat"], ["sun"]],
      meridiem: [
        ["am", "a.m."],
        ["pm", "p.m."],
      ],
      phones: { country: "44", trunk: "0" },
      pivot: 1970,
    });
  });

  it("allows an empty defaults block", () => {
    expect(compiled("language 1", "defaults", "recipe r").defaults).toEqual({});
  });

  it("reads offsets as time zones", () => {
    expect(defaults('timezone "+03:00"')).toEqual({ timezone: "+03:00" });
    expect(defaults('timezone "-09:30"')).toEqual({ timezone: "-09:30" });
  });

  it.each([
    [
      'currency "usd"',
      '3:12 "usd" isn\'t a currency code: use three capital letters, like "USD"',
    ],
    ["currency USD", '3:12 expected a currency code, like "USD", found "USD"'],
    [
      'timezone "Mars/Olympus"',
      '3:12 "Mars/Olympus" isn\'t a time zone: use an offset like "+03:00" or a name like "Europe/Berlin"',
    ],
    [
      'timezone "+24:00"',
      '3:12 "+24:00" isn\'t a time zone: use an offset like "+03:00" or a name like "Europe/Berlin"',
    ],
    [
      'timezone "3"',
      '3:12 "3" isn\'t a time zone: use an offset like "+03:00" or a name like "Europe/Berlin"',
    ],
    [
      "dates sideways",
      '3:9 dates must be day-first or month-first, not "sideways"',
    ],
    [
      'dates "day-first"',
      '3:9 dates must be day-first or month-first, not the string "day-first"',
    ],
    [
      'numbers "1.234.56"',
      '3:11 "1.234.56" isn\'t a number format: write 1234.56 the way messages do, like "1,234.56", "1.234,56" or "1,23,456.78"',
    ],
    [
      'months "jan" "feb"',
      "3:21 months needs 12 names, January first; found 2",
    ],
    [
      'weekdays "mo" "tu"',
      '3:12 "mo" isn\'t a name list: names of three or more letters, separated by /',
    ],
    [
      'meridiem "am"',
      '3:16 expected the PM words, like "pm/p.m.", found the end of the line',
    ],
    ['meridiem "a m" "pm"', '3:12 "a m" isn\'t a list of words separated by /'],
    ['meridiem "am/" "pm"', '3:12 "am/" isn\'t a list of words separated by /'],
    ['phones country "44"', '3:22 expected "trunk", found the end of the line'],
    [
      'phones country "0" trunk "0"',
      '3:18 "0" isn\'t a country calling code: 1 to 3 digits, like "44"',
    ],
    [
      'phones country "44" trunk "+"',
      '3:29 "+" isn\'t a trunk prefix: 1 or 2 digits, like "0"',
    ],
    ["pivot 70", "3:9 pivot is a four-digit year, like 1970"],
    [
      "colour blue",
      '3:3 unknown default "colour": use currency, timezone, dates, numbers, months, weekdays, meridiem, phones or pivot',
    ],
    ['"currency"', '3:3 expected a default, found the string "currency"'],
    ['currency "EUR" "USD"', '3:18 unexpected the string "USD"'],
  ])("refuses %s", (line, error) => {
    expect(defaultErrors(line)).toEqual([error]);
  });

  it("refuses a default set twice", () => {
    expect(defaultErrors('currency "EUR"', 'currency "USD"')).toEqual([
      "4:3 the default currency is set twice",
    ]);
  });

  it("refuses blocks under defaults", () => {
    expect(defaultErrors('currency "EUR"', '  currency "USD"')).toEqual([
      "4:1 unexpected indented block",
    ]);
  });
});

describe("defines (5, 11.9)", () => {
  it("compiles defines and uses", () => {
    const file = compiled(
      "language 1",
      "define money_part",
      "  capture amount = money",
      "define both",
      "  use money_part",
      "recipe r",
      "  use both",
      "  check amount > 0",
    );
    expect(file.defines).toEqual({
      money_part: [
        { line: 3, op: "capture", name: "amount", match: [{ money: {} }] },
      ],
      both: [{ line: 5, op: "use", name: "money_part" }],
    });
  });

  it("needs a name and a step", () => {
    expect(errors("language 1", "define", "  expect end", "recipe r")).toEqual([
      "2:7 expected a define name, found the end of the line",
    ]);
    expect(errors("language 1", "define d", "recipe r")).toEqual([
      "2:9 define needs at least one indented step",
    ]);
    expect(
      errors("language 1", "define find", "  expect end", "recipe r"),
    ).toEqual(['2:8 "find" is reserved and can\'t be a define name']);
  });

  it("refuses unknown and repeated defines", () => {
    expect(
      errors(
        "language 1",
        "define d",
        "  expect end",
        "define d",
        "  expect end",
        "recipe r",
        "  use e",
      ),
    ).toEqual(["4:8 define d is defined twice"]);
    expect(errors("language 1", "recipe r", "  optional", "    use e")).toEqual(
      ["4:9 there's no define e"],
    );
  });

  it("refuses defines that use themselves", () => {
    expect(
      errors("language 1", "define d", "  use d", "recipe r", "  use d"),
    ).toEqual(["3:7 define d uses itself"]);
    expect(
      errors(
        "language 1",
        "define a",
        "  use b",
        "define b",
        "  either",
        "    use c",
        "  or",
        "    expect end",
        "define c",
        "  use a",
        "recipe r",
        "  use a",
      ),
    ).toEqual(["10:7 define a uses itself through b, c"]);
  });
});

describe("recipes (10, 11.10)", () => {
  it("reads status and when", () => {
    const [r] = compiled(
      "language 1",
      "recipe r",
      "  status coming",
      '  when contains "a" | ~"bravo" and not starts with code',
      "  when matches /x/i",
    ).recipes;
    expect(r.status).toBe("coming");
    expect(r.when).toEqual([
      { contains: [{ words: ["a"] }, { words: ["bravo"], fuzzy: true }] },
      { not: true, startsWith: [{ code: {} }] },
      { matches: { source: "x", flags: "i" } },
    ]);
  });

  it("keeps status, when, steps and output in order", () => {
    expect(
      errors(
        "language 1",
        "recipe r",
        '  when contains "a"',
        "  status coming",
        "  expect end",
        '  when contains "b"',
        "  output",
        "    a = 1",
        "  expect end",
        "  output",
      ),
    ).toEqual([
      "4:1 status comes first in a recipe",
      "6:1 when lines come before the steps",
      "9:1 steps can't come after output",
      "10:1 a recipe has one output block",
    ]);
  });

  it("checks status and when lines", () => {
    expect(stepErrors("status maybe")).toEqual([
      '3:10 status must be supported or coming, not "maybe"',
    ]);
    expect(stepErrors("status coming now")).toEqual(['3:17 unexpected "now"']);
    expect(stepErrors("when has x")).toEqual([
      '3:8 expected contains, starts with or matches, found "has"',
    ]);
    expect(stepErrors('when starts "a"')).toEqual([
      '3:15 expected "with", found the string "a"',
    ]);
    expect(stepErrors('when matches "a"')).toEqual([
      '3:16 matches needs a pattern, found the string "a"',
    ]);
    expect(stepErrors('when contains "a" "b"')).toEqual([
      '3:21 unexpected the string "b"',
    ]);
    expect(stepErrors("when matches /(a+)+/")).toEqual([
      "3:16 nested unbounded quantifier at `(a+)+`",
    ]);
  });

  it("refuses repeated recipes and bad names", () => {
    expect(
      errors("language 1", "recipe r", "recipe r", "recipe Big", "recipe 1"),
    ).toEqual([
      "3:8 recipe r is defined twice",
      '4:8 expected a recipe name, found "Big"',
      "5:8 expected a recipe name, found 1",
    ]);
  });

  it("allows a recipe with nothing in it", () => {
    expect(compiled("language 1", "recipe r").recipes[0]).toMatchObject({
      steps: [],
      output: {},
    });
  });

  it("refuses recipe lines in step blocks", () => {
    expect(stepErrors("optional", '  when contains "a"')).toEqual([
      "4:5 when goes directly in a recipe",
    ]);
  });
});

describe("steps (11)", () => {
  it("compiles every step", () => {
    expect(
      steps(
        'expect "paid" | end',
        "find code within 3 words",
        "find /x/",
        "capture a = money",
        'capture b = text until phone | "on"',
        "capture /(?<c>\\d+) (?<d>\\w+)?/",
        "skip word",
        "skip 2 words",
        "check a > 0",
        "let e = upper(b)",
      ),
    ).toEqual([
      {
        line: 3,
        op: "expect",
        match: [{ words: ["paid"] }, { end: true }],
      },
      { line: 4, op: "find", match: [{ code: {} }], within: 3 },
      { line: 5, op: "find", match: [{ pattern: { source: "x", flags: "" } }] },
      { line: 6, op: "capture", name: "a", match: [{ money: {} }] },
      {
        line: 7,
        op: "capture",
        name: "b",
        until: [{ phone: {} }, { words: ["on"] }],
      },
      {
        line: 8,
        op: "capture",
        pattern: { source: "(?<c>\\d+) (?<d>\\w+)?", flags: "" },
        groups: ["c", "d"],
      },
      { line: 9, op: "skip", match: [{ word: { min: 1, max: 1 } }] },
      { line: 10, op: "skip", words: 2 },
      {
        line: 11,
        op: "check",
        expr: { op: ">", left: { var: "a" }, right: { value: 0 } },
      },
      {
        line: 12,
        op: "let",
        name: "e",
        expr: { call: "upper", args: [{ var: "b" }] },
      },
    ]);
  });

  it("compiles optional and either blocks", () => {
    expect(
      steps(
        "optional",
        "  capture p = phone",
        "either",
        "  expect end",
        "or",
        "  skip word",
        "  expect end",
        "or",
        "  optional",
        "    expect end",
      ),
    ).toEqual([
      {
        line: 3,
        op: "optional",
        steps: [{ line: 4, op: "capture", name: "p", match: [{ phone: {} }] }],
      },
      {
        line: 5,
        op: "either",
        branches: [
          [{ line: 6, op: "expect", match: [{ end: true }] }],
          [
            { line: 8, op: "skip", match: [{ word: { min: 1, max: 1 } }] },
            { line: 9, op: "expect", match: [{ end: true }] },
          ],
          [
            {
              line: 11,
              op: "optional",
              steps: [{ line: 12, op: "expect", match: [{ end: true }] }],
            },
          ],
        ],
      },
    ]);
  });

  it("checks blocks", () => {
    expect(stepErrors("optional")).toEqual([
      "3:11 optional needs at least one indented step",
    ]);
    expect(stepErrors("either", "  expect end")).toEqual([
      "3:1 either needs at least one or",
    ]);
    expect(stepErrors("either", "  expect end", "or")).toEqual([
      "5:5 or needs at least one indented step",
    ]);
    expect(stepErrors("or", "  expect end")).toEqual([
      "3:1 or goes after an either block",
    ]);
    expect(stepErrors("optional now", "  expect end")).toEqual([
      '3:12 unexpected "now"',
    ]);
    expect(
      stepErrors("either x", "  expect end", "or y", "  expect end"),
    ).toEqual(['3:10 unexpected "x"', '5:6 unexpected "y"']);
  });

  it.each([
    ["expect", "3:9 expected a matcher, found the end of the line"],
    ["expect end end", '3:14 unexpected "end"'],
    [
      "find code within words",
      '3:20 expected a number of words, found "words"',
    ],
    [
      "find code within 0 words",
      "3:20 a number of words must be a whole number of at least 1",
    ],
    ["find code within 2", '3:21 expected "words", found the end of the line'],
    ["capture = money", '3:11 expected a variable name, found "="'],
    [
      "capture when = money",
      '3:11 "when" is reserved and can\'t be a variable name',
    ],
    ["capture a money", '3:13 expected "=", found "money"'],
    ["capture a = text", '3:19 expected "until", found the end of the line'],
    ["capture a = end", "3:15 end has no value to capture"],
    ['capture a = "x" | end', "3:15 end has no value to capture"],
    [
      "capture /(\\d+)/",
      "3:11 capture /…/ needs a named group, like (?<amount>…), or use capture name = /…/",
    ],
    [
      "capture /(?<Big>\\d+)/",
      "3:11 the group name \"Big\" isn't a variable name: start with a lowercase letter, and don't use a reserved word",
    ],
    [
      "capture /(?<end>\\d+)/",
      "3:11 the group name \"end\" isn't a variable name: start with a lowercase letter, and don't use a reserved word",
    ],
    [
      "skip 1.5 words",
      "3:8 a number of words must be a whole number of at least 1",
    ],
    [
      "skip 2",
      "3:8 expected a matcher (words in quotes, a pattern, end, or code, number, money, date, time, phone, word, words), found 2",
    ],
    ["let = 1", '3:7 expected a variable name, found "="'],
    ["let a 1", '3:9 expected "=", found 1'],
    ["use", "3:6 expected a define name, found the end of the line"],
    ["check", "3:8 expected a value, found the end of the line"],
    [
      "jump 3",
      '3:3 expected a step (expect, find, capture, skip, optional, either, check, let, use), found "jump"',
    ],
    [
      '"x"',
      '3:3 expected a step (expect, find, capture, skip, optional, either, check, let, use), found the string "x"',
    ],
  ])("refuses %s", (line, error) => {
    expect(stepErrors(line)).toEqual([error]);
  });

  it("refuses status inside a block", () => {
    expect(stepErrors("optional", "  status coming")).toEqual([
      "4:5 status goes directly in a recipe",
    ]);
  });

  it("refuses output inside a define", () => {
    expect(
      errors("language 1", "define d", "  output", "recipe r", "  use d"),
    ).toEqual(["3:3 output goes directly in a recipe"]);
  });
});

describe("matchers (12)", () => {
  const match = (text: string) => {
    const [step] = steps(`expect ${text}`);
    return (step as { match: unknown[] }).match;
  };
  const matchErrors = (text: string) => stepErrors(`expect ${text}`);

  it("splits quoted words as messages are split", () => {
    expect(match('"Sent  to:"')).toEqual([{ words: ["Sent", "to"] }]);
    expect(match('~"M-PESA balance"')).toEqual([
      { words: ["M-PESA", "balance"], fuzzy: true },
    ]);
    expect(matchErrors('"..."')).toEqual(["3:10 these quotes hold no words"]);
    expect(matchErrors("~code")).toEqual([
      '3:11 ~ goes before words in quotes, found "code"',
    ]);
  });

  it.each([
    ["code(length 10, caps)", { code: { length: [10, 10], caps: true } }],
    [
      "code(length 6..8, mixed, ascii)",
      { code: { length: [6, 8], mixed: true, ascii: true } },
    ],
    ["code(letters)", { code: { letters: true } }],
    ["code(digits)", { code: { digits: true } }],
    ["number", { number: {} }],
    [
      'number(format "1.234,56", integer, signed, min 1, max 100)',
      {
        number: {
          format: "1.234,56",
          integer: true,
          signed: true,
          min: 1,
          max: 100,
        },
      },
    ],
    [
      'money(currency "KES", mark required, format "1 234,56", signed)',
      {
        money: {
          currency: "KES",
          mark: "required",
          format: "1 234,56",
          signed: true,
        },
      },
    ],
    [
      'money(marks "$" "US$", negative "DR" "CR")',
      { money: { marks: ["$", "US$"], negative: ["DR", "CR"] } },
    ],
    ["money(mark none)", { money: { mark: "none" } }],
    ["date", { date: {} }],
    [
      "date(order month-first, year optional)",
      { date: { order: "month-first", yearOptional: true } },
    ],
    ["time(12h)", { time: { clock: "12h" } }],
    [
      "time(24h, compact, zone)",
      { time: { clock: "24h", compact: true, zone: true } },
    ],
    ["time(either)", { time: { clock: "either" } }],
    [
      'phone(country "254" trunk "0", digits 9..12)',
      { phone: { national: { country: "254", trunk: "0" }, digits: [9, 12] } },
    ],
    ["phone(digits 10)", { phone: { digits: [10, 10] } }],
    ["word", { word: { min: 1, max: 1 } }],
    ["words(3)", { word: { min: 3, max: 3 } }],
    ["words(1..6)", { word: { min: 1, max: 6 } }],
    ["/a b/su", { pattern: { source: "a b", flags: "su" } }],
  ])("compiles %s", (text, compiledMatcher) => {
    expect(match(text)).toEqual([compiledMatcher]);
  });

  it.each([
    ["code()", "3:15 empty options: leave out the brackets"],
    [
      "code(size 3)",
      '3:15 unknown option "size" for code: use length, caps, letters, digits, mixed, ascii',
    ],
    ["code(caps, caps)", "3:21 the option caps is given twice"],
    ["code(caps 1)", "3:20 caps takes no value"],
    ["code(letters, digits)", "3:24 letters and digits can't be used together"],
    [
      "code(length)",
      "3:15 length needs a number or a range: length 10, length 8..12",
    ],
    ["code(length 0)", "3:22 lengths must be whole numbers of at least 1"],
    ["code(length 2.5)", "3:22 lengths must be whole numbers of at least 1"],
    ["code(length 8..6)", "3:22 the range 8..6 is backwards"],
    ["code(length 8..)", '3:25 expected the end of the range, found ")"'],
    ["code(length 3", '3:23 expected ")", found the end of the line'],
    ["code(caps;", '3:19 unexpected character ";"'],
    ["code(3)", "3:15 expected an option, found 3"],
    ["code(caps =)", '3:20 unexpected "=" in an option'],
    [
      'number(format "1.234.56")',
      '3:24 "1.234.56" isn\'t a number format: write 1234.56 the way messages do, like "1,234.56", "1.234,56" or "1,23,456.78"',
    ],
    ["number(format 1)", '3:17 format needs one string: format "1.234,56"'],
    ["number(min 10, max 5)", "3:25 max 5 is less than min 10"],
    ["number(min)", "3:17 min needs a number: min 100"],
    [
      'money(currency "kes")',
      '3:25 "kes" isn\'t a currency code: use three capital letters, like "USD"',
    ],
    ["money(mark always)", '3:21 mark must be required or none, not "always"'],
    ['money(mark "none")', "3:16 mark needs required or none"],
    [
      'money(mark none, marks "$")',
      "3:27 mark and marks can't be used together",
    ],
    ["money(marks)", '3:16 marks needs one or more strings: marks "$" "US$"'],
    [
      'money(negative "")',
      '3:16 negative needs one or more strings: negative "DR"',
    ],
    [
      "money(integer)",
      '3:16 unknown option "integer" for money: use currency, mark, marks, format, signed, negative',
    ],
    [
      "date(order sideways)",
      '3:21 order must be day-first or month-first, not "sideways"',
    ],
    ["date(year required)", '3:20 year must be optional, not "required"'],
    ["time(12h, 24h)", "3:20 12h and 24h can't be used together"],
    ["time(compact)", "3:15 compact needs 24h"],
    [
      'phone(country "254")',
      '3:16 country needs a code and a trunk prefix: country "44" trunk "0"',
    ],
    [
      'phone(country "+254" trunk "0")',
      '3:24 "+254" isn\'t a country calling code: 1 to 3 digits, like "44"',
    ],
    ["word(2)", "3:14 word takes no options: use words(N) for more"],
    ["words", '3:15 expected "(", found the end of the line'],
    ["words(0)", "3:16 word counts must be whole numbers of at least 1"],
    ["words(3..1)", "3:16 the range 3..1 is backwards"],
    ["words(2", '3:17 expected ")", found the end of the line'],
    ["money |", "3:17 expected a matcher, found the end of the line"],
    [
      "amount",
      '3:10 expected a matcher (words in quotes, a pattern, end, or code, number, money, date, time, phone, word, words), found "amount"',
    ],
    ["/(\\d|\\w)+/", "3:10 overlapping alternatives at `(\\d|\\w)+`"],
  ])("refuses %s", (text, error) => {
    expect(matchErrors(text)).toEqual([error]);
  });
});

describe("expressions (13)", () => {
  const expr = (text: string) => {
    const [step] = steps(
      "let x = 1",
      "let y = 1",
      "let z = 1",
      `let v = ${text}`,
    ).slice(3);
    return (step as { expr: unknown }).expr;
  };
  const exprErrors = (text: string) =>
    stepErrors("let x = 1", `let v = ${text}`);

  it("reads literals", () => {
    expect(expr('"EUR"')).toEqual({ value: "EUR" });
    expect(expr("10.5")).toEqual({ value: 10.5 });
    expect(expr("-3")).toEqual({ value: -3 });
    expect(expr("true")).toEqual({ value: true });
    expect(expr("false")).toEqual({ value: false });
    expect(expr("none")).toEqual({ value: null });
  });

  it("follows precedence", () => {
    expect(expr("x + y * 2 - -z")).toEqual({
      op: "-",
      left: {
        op: "+",
        left: { var: "x" },
        right: { op: "*", left: { var: "y" }, right: { value: 2 } },
      },
      right: { op: "neg", arg: { var: "z" } },
    });
    expect(expr("not x = 1 or y and z")).toEqual({
      op: "or",
      left: {
        op: "not",
        arg: { op: "=", left: { var: "x" }, right: { value: 1 } },
      },
      right: { op: "and", left: { var: "y" }, right: { var: "z" } },
    });
    expect(expr("(x + y) * 2")).toEqual({
      op: "*",
      left: { op: "+", left: { var: "x" }, right: { var: "y" } },
      right: { value: 2 },
    });
  });

  it.each(["=", "!=", "<", "<=", ">", ">="])("reads %s", (op) => {
    expect(expr(`x ${op} y`)).toEqual({
      op,
      left: { var: "x" },
      right: { var: "y" },
    });
  });

  it("reads ranges and lists", () => {
    expect(expr("words(x) 1..6")).toEqual({
      op: "range",
      arg: { call: "words", args: [{ var: "x" }] },
      min: 1,
      max: 6,
    });
    expect(expr('x in ["a", 2, true, none]')).toEqual({
      op: "in",
      arg: { var: "x" },
      values: ["a", 2, true, null],
    });
  });

  it("reads calls", () => {
    expect(expr('datetime(x, time("00:00"), "Europe/Berlin")')).toEqual({
      call: "datetime",
      args: [
        { var: "x" },
        { call: "time", args: [{ value: "00:00" }] },
        { value: "Europe/Berlin" },
      ],
    });
    expect(expr("coalesce(x, y, z, 0)")).toMatchObject({ call: "coalesce" });
    expect(expr('asDate(x, "month-first")')).toMatchObject({ call: "asDate" });
    expect(expr('asTime(x, "12h")')).toMatchObject({ call: "asTime" });
    expect(expr('money(x, "USD")')).toMatchObject({ call: "money" });
    expect(expr("asMoney(x, y)")).toMatchObject({ call: "asMoney" });
    expect(expr("received()")).toEqual({ call: "received", args: [] });
  });

  it.each([
    ["nope(x)", '4:11 unknown function "nope"'],
    ["upper()", "4:11 upper takes 1 argument, not 0"],
    ["replace(x, x)", "4:11 replace takes 3 arguments, not 2"],
    ["datetime(x)", "4:11 datetime takes 2 or 3 arguments, not 1"],
    ["coalesce(x)", "4:11 coalesce takes 2 or more arguments, not 1"],
    ["received(x)", "4:11 received takes no arguments, not 1"],
    [
      'datetime(x, x, "Moon/Base")',
      '4:26 "Moon/Base" isn\'t a time zone: use an offset like "+03:00" or a name like "Europe/Berlin"',
    ],
    [
      'money(x, "usd")',
      '4:20 "usd" isn\'t a currency code: use three capital letters, like "USD"',
    ],
    [
      'asDate(x, "dmy")',
      '4:21 "dmy" isn\'t a date order: use day-first or month-first',
    ],
    ['asTime(x, "13h")', '4:21 "13h" isn\'t a clock: use 12h, 24h, either'],
    ["x-y", '4:11 "x-y" isn\'t a name: put spaces around "-" to subtract'],
    ["x +", "4:14 expected a value, found the end of the line"],
    ["(x", '4:13 expected ")", found the end of the line'],
    ["x 3..1", "4:16 the range 3..1 is backwards"],
    [
      "x in [x]",
      '4:17 expected a string, number, true, false or none, found "x"',
    ],
    ["x in [1", '4:18 expected "]", found the end of the line'],
    ["x x", '4:13 unexpected "x"'],
    ["text", '4:11 expected a value, found "text"'],
  ])("refuses %s", (text, error) => {
    expect(exprErrors(text)).toEqual([error]);
  });
});

describe("output (14)", () => {
  it("compiles fields", () => {
    const [r] = compiled(
      ...recipe(
        "capture a = money",
        "output",
        "  amount = a",
        "  fee = a if a > 0",
        "  all = message",
        '  excerpt = message until "see" | end',
        "  constructor = 1",
      ),
    ).recipes;
    expect(r.output).toEqual({
      amount: { line: 5, value: { var: "a" } },
      fee: {
        line: 6,
        value: { var: "a" },
        if: { op: ">", left: { var: "a" }, right: { value: 0 } },
      },
      all: { line: 7, message: {} },
      excerpt: {
        line: 8,
        message: { until: [{ words: ["see"] }, { end: true }] },
      },
      constructor: { line: 9, value: { value: 1 } },
    });
  });

  it("refuses fields set twice and bad lines", () => {
    expect(
      stepErrors(
        "output now",
        "  a = 1",
        "  a = 2",
        "  message = 1",
        "  b 1",
        "  c = message until",
        "  d = 1 if",
        "    e = 1",
      ),
    ).toEqual([
      '3:10 unexpected "now"',
      "5:5 the field a is set twice",
      '6:5 "message" is reserved and can\'t be a field name',
      '7:7 expected "=", found 1',
      "8:22 expected a matcher, found the end of the line",
      "9:13 expected a value, found the end of the line",
      "10:1 unexpected indented block",
    ]);
  });
});

describe("stacks (14.2)", () => {
  // A language 2 recipe with an output, then these lines.
  const layer = (...lines: string[]) => [
    "language 2",
    "recipe r",
    "  capture ref = code(length 10)",
    "  capture amount = money",
    "  output",
    "    amount = amount",
    ...lines.map((line) => `  ${line}`),
  ];

  it("compiles stacks on", () => {
    const [r] = compiled(
      ...layer(
        "stacks on safaricom send-to-paybill",
        "  base.sourceId = ref",
        "  base.amount = amount",
        '  base.payee contains "KCB"',
        '  base.payee contains "Bank" + " " + "Paybill"',
      ),
    ).recipes;
    expect(r.stacksOn).toEqual({
      plugin: "safaricom",
      ability: "send-to-paybill",
      match: [
        { field: "sourceId", op: "equals", value: { var: "ref" } },
        { field: "amount", op: "equals", value: { var: "amount" } },
        { field: "payee", op: "contains", value: { value: "KCB" } },
        {
          field: "payee",
          op: "contains",
          value: {
            op: "+",
            left: {
              op: "+",
              left: { value: "Bank" },
              right: { value: " " },
            },
            right: { value: "Paybill" },
          },
        },
      ],
    });
  });

  it("has no time: the app decides how long to wait", () => {
    expect(
      errors(
        ...layer("stacks on p a within 5 minutes", "  base.amount = amount"),
      ),
    ).toEqual(['7:17 unexpected "within"']);
  });

  it("reads plugin and ability ids as in manifests", () => {
    const ids = (plugin: string, ability: string) => {
      const stack = compiled(
        ...layer(`stacks on ${plugin} ${ability}`, "  base.amount = amount"),
      ).recipes[0].stacksOn!;
      return [stack.plugin, stack.ability];
    };
    expect(ids("bank-2", "send-to-till")).toEqual(["bank-2", "send-to-till"]);
    expect(ids("i-and-m", "paid-2-till")).toEqual(["i-and-m", "paid-2-till"]);
    expect(ids("within", "text")).toEqual(["within", "text"]);
  });

  it("allows contains more than once on a field, = once", () => {
    expect(() =>
      compiled(
        ...layer(
          "stacks on p a",
          '  base.payee contains "KCB"',
          '  base.payee contains "Paybill"',
          '  base.payee = "KCB Paybill"',
        ),
      ),
    ).not.toThrow();
    expect(
      errors(
        ...layer(
          "stacks on p a",
          "  base.amount = amount",
          "  base.amount = amount",
        ),
      ),
    ).toEqual(["9:5 base.amount is compared with = twice"]);
  });

  it("refuses bad headers", () => {
    const header = (line: string) =>
      errors(...layer(line, "  base.amount = amount"));
    expect(header("stacks safaricom send")).toEqual([
      '7:10 expected "on", found "safaricom"',
    ]);
    expect(header("stacks on Safaricom send")).toEqual([
      '7:13 "Safaricom" isn\'t a plugin id: lowercase letters, digits and dashes, like send-to-till',
    ]);
    expect(header("stacks on bank- send")).toEqual([
      '7:13 "bank-" isn\'t a plugin id: lowercase letters, digits and dashes, like send-to-till',
    ]);
    expect(header('stacks on bank "send"')).toEqual([
      '7:18 expected an ability id, found the string "send"',
    ]);
    expect(header("stacks on bank")).toEqual([
      "7:17 expected an ability id, found the end of the line",
    ]);
    expect(header("stacks on bank send now")).toEqual([
      '7:23 unexpected "now"',
    ]);
  });

  it("refuses bad lines", () => {
    expect(
      errors(
        ...layer(
          "stacks on p a",
          "  amount = amount",
          "  base amount = amount",
          "  base . amount = amount",
          "  base.Amount = amount",
          "  base.text = amount",
          "  base.amount amount",
          "  base.amount =",
          "  base.amount = amount",
          "    base.amount = amount",
        ),
      ),
    ).toEqual([
      '8:5 expected "base", found "amount"',
      '9:10 expected ".", found "amount"',
      "10:5 write base.amount without spaces",
      '11:10 expected a field name, found "Amount"',
      '12:10 "text" is reserved and can\'t be a field name',
      '13:17 expected "=" or contains, found "amount"',
      "14:18 expected a value, found the end of the line",
      "16:1 unexpected indented block",
    ]);
  });

  it("needs at least one line", () => {
    expect(errors(...layer("stacks on p a"))).toEqual([
      "7:16 stacks on needs at least one line, like base.sourceId = code",
    ]);
  });

  it("checks variables and types", () => {
    expect(
      errors(
        ...layer(
          "stacks on p a",
          "  base.sourceId = reference",
          "  base.payee contains amount",
          "  base.payee contains ref",
          "  base.payee contains asNumber(ref)",
          '  base.payee contains coalesce(ref, "x")',
          "  base.note = none",
          "  base.matched = ref = amount",
          "  base.fee = ref - 1",
        ),
      ),
    ).toEqual([
      '8:21 unknown variable "reference": no step in recipe r sets it',
      "9:25 base.payee contains needs text, but this is money",
      "11:25 base.payee contains needs text, but this is number",
      "13:17 base.note needs a value, not none",
      "15:16 base.fee needs a value, not none",
    ]);
  });

  it("comes once, after output", () => {
    const base = (...lines: string[]) => [
      "language 2",
      "recipe r",
      "  capture amount = money",
      ...lines.map((line) => `  ${line}`),
    ];
    const stack = ["stacks on p a", "  base.amount = amount"];
    expect(errors(...base(...stack))).toEqual([
      "4:1 stacks on comes after output",
    ]);
    expect(errors(...base(...stack, "output", "  amount = amount"))).toEqual([
      "4:1 stacks on comes after output",
    ]);
    expect(
      errors(...base("output", "  amount = amount", ...stack, ...stack)),
    ).toEqual(["8:1 a recipe stacks on one base"]);
    expect(
      errors(...base("output", "  amount = amount", ...stack, "expect end")),
    ).toEqual(["8:1 steps can't come after output"]);
  });

  it("goes directly in a recipe", () => {
    expect(
      errors(
        ...layer("optional", "  stacks on p a", "    base.amount = amount"),
      ),
    ).toEqual([
      "7:1 steps can't come after output",
      "8:5 stacks goes directly in a recipe",
      "9:1 unexpected indented block",
    ]);
  });

  it("needs language 2", () => {
    expect(
      errors(
        "language 1",
        "recipe r",
        "  capture amount = money",
        "  output",
        "    amount = amount",
        "  stacks on p a",
        "    base.amount = amount",
      ),
    ).toEqual([
      "6:1 stacks on needs language 2: start the file with language 2",
    ]);
  });

  it("leaves stacksOn out of recipes without one", () => {
    const [r] = compiled(...layer()).recipes;
    expect(r).not.toHaveProperty("stacksOn");
  });
});

describe("variables (9, 13)", () => {
  it("knows variables set anywhere in the recipe, its defines included", () => {
    expect(() =>
      compiled(
        "language 1",
        "define tail",
        "  optional",
        "    capture balance = money",
        "recipe r",
        "  capture /(?<code>\\w+)/",
        "  use tail",
        "  either",
        "    let t = 1",
        "  or",
        "    expect end",
        "  check balance > t",
        "  output",
        "    code = code",
      ),
    ).not.toThrow();
  });

  it("refuses variables nothing sets", () => {
    expect(
      errors(
        "language 1",
        "define d",
        "  check y",
        "define unused",
        "  check nobody",
        "recipe r",
        "  let a = b + b",
        "  use d",
        "  output",
        "    f = c if d",
        "recipe s",
        "  let y = 1",
        "  use d",
      ),
    ).toEqual([
      '3:9 unknown variable "y": no step in recipe r sets it',
      '7:11 unknown variable "b": no step in recipe r sets it',
      '7:15 unknown variable "b": no step in recipe r sets it',
      '10:9 unknown variable "c": no step in recipe r sets it',
      '10:14 unknown variable "d": no step in recipe r sets it',
    ]);
  });
});

describe("limits (17)", () => {
  it("allows up to 100 recipes", () => {
    const many = (n: number) => [
      "language 1",
      ...Array.from({ length: n }, (_, i) => `recipe r${i}`),
    ];
    expect(compiled(...many(100)).recipes).toHaveLength(100);
    expect(errors(...many(101))).toEqual([
      "102:1 a file can hold at most 100 recipes",
    ]);
  });

  it("allows up to 200 steps, counting blocks and defines", () => {
    const lines = (n: number) => Array.from({ length: n }, () => "  skip word");
    const file = (n: number) => [
      "language 1",
      "define d",
      ...lines(n),
      "recipe r",
      "  optional",
      "  " + lines(1)[0],
      "  use d",
    ];
    // optional, its step and use: 3, plus the define's steps.
    expect(() => compiled(...file(197))).not.toThrow();
    expect(errors(...file(198))).toEqual([
      "201:1 recipe r has 201 steps; the limit is 200",
    ]);
  });

  it("counts defines that use each other many times quickly", () => {
    const chain = (n: number) => [
      "language 1",
      "define d0",
      "  let v = 1",
      ...Array.from({ length: n }, (_, i) => [
        `define d${i + 1}`,
        `  use d${i}`,
        `  use d${i}`,
      ]).flat(),
      "recipe r",
      `  use d${n}`,
    ];
    const started = Date.now();
    const lines = chain(40);
    expect(errors(...lines)).toEqual([
      `${lines.length - 1}:1 recipe r has ${3 * 2 ** 40 - 1} steps; the limit is 200`,
    ]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("finds optional nested too deep through a define used many times", () => {
    const lines = [
      "language 1",
      "define d0",
      "  optional",
      "    optional",
      "      optional",
      "        expect end",
      "define d1",
      "  use d0",
      "  use d0",
      "recipe r",
      "  optional",
      "    optional",
      "      use d1",
    ];
    expect(errors(...lines)).toEqual([
      "5:1 optional and either nest at most 4 levels deep (recipe r)",
    ]);
  });

  it("allows optional and either 4 levels deep, through defines", () => {
    const nest = (depth: number, indent = 1) =>
      Array.from(
        { length: depth },
        (_, i) => `${"  ".repeat(indent + i)}optional`,
      );
    const deep = (depth: number) => [
      "language 1",
      "define d",
      ...nest(depth - 1),
      `${"  ".repeat(depth)}expect end`,
      "recipe r",
      "  optional",
      "    use d",
    ];
    expect(() => compiled(...deep(4))).not.toThrow();
    expect(errors(...deep(5))).toEqual([
      "6:1 optional and either nest at most 4 levels deep (recipe r)",
    ]);
  });

  it("allows expressions 64 levels deep, as loading does", () => {
    const file = (e: string) =>
      recipe("capture n = number", `let x = ${e}`, "check x > 0");
    const shapes = [
      (k: number) => Array(k).fill("n").join(" + "),
      (k: number) => "- ".repeat(k - 1) + "n",
      (k: number) => "trim(".repeat(k - 1) + "n" + ")".repeat(k - 1),
    ];
    for (const shape of shapes) {
      expect(load(compiled(...file(shape(64))))).toMatchObject({ ok: true });
      expect(errors(...file(shape(65)))).toEqual([
        "4:11 expressions nest at most 64 levels deep",
      ]);
    }
  });

  it("refuses deep brackets without running out of stack", () => {
    const deep = "(".repeat(5_000) + "1" + ")".repeat(5_000);
    expect(errors(...recipe(`check ${deep}`))).toEqual([
      "3:74 expressions nest at most 64 levels deep",
    ]);
  });

  it("allows up to 50 variables", () => {
    const file = (n: number) =>
      recipe(...Array.from({ length: n }, (_, i) => `let v${i} = 1`));
    expect(() => compiled(...file(50))).not.toThrow();
    expect(errors(...file(51))).toEqual([
      "2:1 recipe r sets 51 variables; the limit is 50",
    ]);
  });
});

describe("properties", () => {
  const line = fc
    .array(
      fc.constantFrom(
        "language",
        "1",
        "2",
        "defaults",
        "define",
        "recipe",
        "r",
        "d",
        "status",
        "coming",
        "when",
        "contains",
        "not",
        "expect",
        "find",
        "capture",
        "skip",
        "optional",
        "either",
        "or",
        "check",
        "let",
        "use",
        "output",
        "message",
        "until",
        "text",
        "within",
        "words",
        "a",
        "=",
        "money",
        "code(length 10)",
        "words(2)",
        '"sent to"',
        "/(?<g>x)/",
        "/(a+)+/",
        "|",
        "+",
        "and",
        "if",
        "1..3",
        "(",
        ")",
        "end",
        "#",
        '"',
        "stacks on",
        "p a",
        "within 5 minutes",
        "base.a",
        ".",
        "hours",
      ),
      { maxLength: 6 },
    )
    .chain((words) =>
      fc.nat({ max: 3 }).map((level) => "  ".repeat(level) + words.join(" ")),
    );
  const file = fc
    .array(line, { maxLength: 12 })
    .map((lines) => ["language 2", ...lines].join("\n"));

  it("compiles or reports errors on lines of the file, never throwing", () => {
    fc.assert(
      fc.property(file, (text) => {
        const result = compile(text);
        if (result.ok) return;
        const count = text.split("\n").length;
        expect(result.errors.length).toBeGreaterThan(0);
        for (const error of result.errors) {
          expect(error.line).toBeGreaterThanOrEqual(1);
          expect(error.line).toBeLessThanOrEqual(count);
          expect(error.column).toBeGreaterThanOrEqual(1);
          expect(error.message).not.toBe("");
        }
      }),
      { numRuns: Number(process.env.FUZZ_RUNS ?? 500) },
    );
  });

  it("produces plain JSON, the same every time", () => {
    fc.assert(
      fc.property(file, (text) => {
        const result = compile(text);
        if (!result.ok) return;
        expect(JSON.parse(JSON.stringify(result.file))).toEqual(result.file);
        expect(compile(text)).toEqual(result);
      }),
      { numRuns: Number(process.env.FUZZ_RUNS ?? 500) },
    );
  });

  it("never throws on any text", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), (text) => {
        expect(compile(`language 1\n${text}`)).toHaveProperty("ok");
      }),
    );
  }, 60_000);
});
