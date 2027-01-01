import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { FUNCTIONS } from "../compiled";
import { compile } from "../compiler/compile";
import { compiled } from "../testing/run";
import { load } from "./load";

const spec = readFileSync(join(__dirname, "../../SPEC.md"), "utf8");
const examples = [...spec.matchAll(/```\n(language \d\n[\s\S]*?)```/g)]
  .map((m) => m[1])
  .filter((block) => !block.includes("…"));

// A compiled file, through JSON as it would be shipped.
const shipped = (source: string) =>
  JSON.parse(JSON.stringify(compiled(source)));

const everything = shipped(
  [
    "language 2",
    "defaults",
    '  currency "EUR"',
    '  timezone "Europe/Berlin"',
    "  dates month-first",
    '  numbers "1.234,56"',
    '  months "jan" "feb" "mär" "apr" "mai" "jun" "jul" "aug" "sep" "okt" "nov" "dez"',
    '  weekdays "mon" "die" "mit" "don" "fre" "sam" "son"',
    '  meridiem "am/a.m." "pm/p.m."',
    '  phones country "49" trunk "0"',
    "  pivot 1970",
    "define d",
    "  optional",
    '    find ~"saldo" within 3 words',
    "recipe r",
    "  status supported",
    '  when contains "a" and not starts with code(length 2..3, caps, mixed, ascii) and matches /x/i',
    '  expect number(format "1,234.56", integer, signed, min 1, max 9) | end',
    '  capture m = money(currency "USD", mark required, format "1234,56", signed, negative "DR")',
    '  capture n = money(marks "$")',
    "  capture t = time(24h, compact, zone)",
    '  capture p = phone(country "44" trunk "0", digits 10..12)',
    "  capture w = text until words(2..3) | date(order day-first, year optional)",
    "  capture /(?<g>x)/",
    "  skip 2 words",
    "  skip word",
    "  use d",
    "  either",
    '    check m > 0 and not (n = none) or w in ["a", 1, true, none]',
    "  or",
    "    let v = -coalesce(m, n) * 2 + 1 - 1",
    "  check v 1..5",
    "  output",
    "    a = message",
    '    b = message until "x"',
    "    c = v if v != 1",
    "  stacks on bank-2 send-to-till",
    "    base.amount = m",
    '    base.payee contains "Shop"',
    "    base.payee contains upper(w)",
  ].join("\n"),
);

describe("load (18)", () => {
  it("loads every spec example", () => {
    expect(examples).toHaveLength(5);
    for (const example of examples) {
      expect(load(shipped(example))).toMatchObject({ ok: true });
    }
  });

  it("loads a file using every part of the language", () => {
    expect(load(everything)).toEqual({ ok: true, file: everything });
  });

  it("loads whatever the compiler makes", () => {
    const line = fc.constantFrom(
      '  expect "a"',
      "  find code within 2 words",
      "  capture x = money",
      "  capture y = text until end",
      "  optional",
      "    skip 1 words",
      "  either",
      "    check x > 1",
      "  or",
      "    let x = 1",
      '  when contains "b"',
      "  output",
      "    f = x",
      "  stacks on p a",
      "    base.f = x",
      "    base.g contains y",
    );
    fc.assert(
      fc.property(fc.array(line, { maxLength: 10 }), (lines) => {
        const result = compile(["language 2", "recipe r", ...lines].join("\n"));
        if (!result.ok) return;
        expect(load(JSON.parse(JSON.stringify(result.file)))).toMatchObject({
          ok: true,
        });
      }),
      { numRuns: Number(process.env.FUZZ_RUNS ?? 300) },
    );
  });

  it("refuses files for a newer language without reading them", () => {
    expect(load({ language: 3, anything: true })).toEqual({
      ok: false,
      reason: "needs a newer version",
      errors: [],
    });
  });

  // A copy of `everything` with one change.
  // The file as plain JSON, to break on purpose.
  // oxlint-disable-next-line no-explicit-any
  type Json = any;
  const changed = (change: (file: Json) => void) => {
    const copy: Json = structuredClone(everything);
    change(copy);
    return load(copy);
  };

  it.each([
    ["not an object", () => load("hello"), "file: expected an object"],
    [
      "a missing key",
      () => changed((f) => delete f.defines),
      "file.defines: missing",
    ],
    [
      "an unknown key",
      () => changed((f) => (f.extra = 1)),
      "file.extra: unknown key",
    ],
    [
      "a bad version",
      () => changed((f) => (f.language = 0)),
      "file.language: expected a whole number from 1 to 9007199254740991",
    ],
    [
      "no recipes",
      () => changed((f) => (f.recipes = [])),
      "file.recipes: expected at least 1 items",
    ],
    [
      "a bad currency",
      () => changed((f) => (f.defaults.currency = "usd")),
      "file.defaults.currency: expected a currency code",
    ],
    [
      "a bad zone",
      () => changed((f) => (f.defaults.timezone = "Mars")),
      "file.defaults.timezone: expected a time zone",
    ],
    [
      "a bad format",
      () => changed((f) => (f.defaults.numbers = "1.2.3")),
      "file.defaults.numbers: expected a number format",
    ],
    [
      "eleven months",
      () => changed((f) => f.defaults.months.pop()),
      "file.defaults.months: expected 12 items",
    ],
    [
      "a bad pivot",
      () => changed((f) => (f.defaults.pivot = 70)),
      "file.defaults.pivot: expected a whole number from 1000 to 9999",
    ],
    [
      "a bad name",
      () => changed((f) => (f.recipes[0].name = "Big")),
      "file.recipes[0].name: expected a name",
    ],
    [
      "a bad status",
      () => changed((f) => (f.recipes[0].status = "maybe")),
      'file.recipes[0].status: expected one of "supported", "coming"',
    ],
    [
      "an unknown op",
      () => changed((f) => (f.recipes[0].steps[0].op = "jump")),
      "file.recipes[0].steps[0]: expected a step",
    ],
    [
      "a bad line",
      () => changed((f) => (f.recipes[0].steps[0].line = 0)),
      "file.recipes[0].steps[0].line: expected a whole number from 1 to 9007199254740991",
    ],
    [
      "no matcher",
      () => changed((f) => (f.recipes[0].steps[0].match = [{}])),
      "file.recipes[0].steps[0].match[0]: expected a matcher",
    ],
    [
      "two matchers in one",
      () =>
        changed(
          (f) =>
            (f.recipes[0].steps[0].match = [
              { end: true, word: { min: 1, max: 1 } },
            ]),
        ),
      "file.recipes[0].steps[0].match[0]: expected a matcher",
    ],
    [
      "a bad option",
      () =>
        changed((f) => (f.recipes[0].steps[0].match[0].number.integer = false)),
      "file.recipes[0].steps[0].match[0].number.integer: expected true",
    ],
    [
      "a backwards range",
      () =>
        changed(
          (f) => (f.recipes[0].steps[4].match[0].phone.digits = [12, 10]),
        ),
      "file.recipes[0].steps[4].match[0].phone.digits: the range is backwards",
    ],
    [
      "an unsafe pattern",
      () => changed((f) => (f.recipes[0].when[2].matches.source = "(a+)+")),
      "file.recipes[0].when[2].matches: nested unbounded quantifier at `(a+)+`",
    ],
    [
      "a bad flag",
      () => changed((f) => (f.recipes[0].when[2].matches.flags = "g")),
      "file.recipes[0].when[2].matches.flags: expected flags from i, s and u",
    ],
    [
      "a repeated flag",
      () => changed((f) => (f.recipes[0].when[2].matches.flags = "ii")),
      "file.recipes[0].when[2].matches.flags: expected flags from i, s and u",
    ],
    [
      "a bad test",
      () => changed((f) => (f.recipes[0].when[0] = { has: [] })),
      "file.recipes[0].when[0]: expected a when test",
    ],
    [
      "an unknown function",
      () =>
        changed(
          (f) => (f.recipes[0].output.c.value = { call: "eval", args: [] }),
        ),
      `file.recipes[0].output.c.value.call: expected one of ${Object.keys(
        FUNCTIONS,
      )
        .map((name) => `"${name}"`)
        .join(", ")}`,
    ],
    [
      "a bad expression",
      () => changed((f) => (f.recipes[0].output.c.if = { op: "^" })),
      "file.recipes[0].output.c.if: expected an expression",
    ],
    [
      "a bad literal",
      () => changed((f) => (f.recipes[0].output.c.value = { value: {} })),
      "file.recipes[0].output.c.value.value: expected a number",
    ],
    [
      "a bad call",
      () =>
        changed(
          (f) => (f.recipes[0].output.c.value = { call: "upper", args: [] }),
        ),
      "file.recipes[0].output.c.value.args: wrong number of arguments for upper",
    ],
    [
      "a bad field name",
      () => changed((f) => (f.recipes[0].output.Big = f.recipes[0].output.c)),
      "file.recipes[0].output.Big: expected a name",
    ],
    [
      "an either with one branch",
      () => changed((f) => f.recipes[0].steps[10].branches.pop()),
      "file.recipes[0].steps[10].branches: expected at least 2 items",
    ],
    [
      "a bad skip",
      () => changed((f) => (f.recipes[0].steps[7].words = 0)),
      "file.recipes[0].steps[7].words: expected a whole number from 1 to 9007199254740991",
    ],
    [
      "a missing define",
      () => changed((f) => (f.recipes[0].steps[9].name = "nope")),
      'recipes[0]: uses a missing define "nope"',
    ],
    [
      "groups that aren't the pattern's",
      () => changed((f) => (f.recipes[0].steps[6].groups = ["h"])),
      "recipes[0]: line 24 lists groups that aren't the pattern's",
    ],
    [
      "a bad plugin id",
      () => changed((f) => (f.recipes[0].stacksOn.plugin = "Bank")),
      "file.recipes[0].stacksOn.plugin: expected an id like send-to-till",
    ],
    [
      "a bad ability id",
      () => changed((f) => (f.recipes[0].stacksOn.ability = "send--till")),
      "file.recipes[0].stacksOn.ability: expected an id like send-to-till",
    ],
    [
      "a time",
      () => changed((f) => (f.recipes[0].stacksOn.withinSeconds = 600)),
      "file.recipes[0].stacksOn.withinSeconds: unknown key",
    ],
    [
      "no stack lines",
      () => changed((f) => (f.recipes[0].stacksOn.match = [])),
      "file.recipes[0].stacksOn.match: expected at least 1 items",
    ],
    [
      "a bad stack op",
      () => changed((f) => (f.recipes[0].stacksOn.match[0].op = "like")),
      'file.recipes[0].stacksOn.match[0].op: expected one of "equals", "contains"',
    ],
    [
      "a bad stack field",
      () => changed((f) => (f.recipes[0].stacksOn.match[0].field = "Big")),
      "file.recipes[0].stacksOn.match[0].field: expected a name",
    ],
    [
      "a bad stack value",
      () =>
        changed((f) => (f.recipes[0].stacksOn.match[0].value = { op: "^" })),
      "file.recipes[0].stacksOn.match[0].value: expected an expression",
    ],
    [
      "an unknown stack key",
      () => changed((f) => (f.recipes[0].stacksOn.line = 3)),
      "file.recipes[0].stacksOn.line: unknown key",
    ],
    [
      "a field compared with equals twice",
      () =>
        changed((f) =>
          f.recipes[0].stacksOn.match.push(f.recipes[0].stacksOn.match[0]),
        ),
      "recipes[0].stacksOn: a field compared with equals twice",
    ],
    [
      "stacks on in language 1",
      () => changed((f) => (f.language = 1)),
      "recipes[0].stacksOn: needs language 2",
    ],
    [
      "a define that uses itself",
      () => changed((f) => (f.defines.d = [{ line: 1, op: "use", name: "d" }])),
      "defines.d: uses itself",
    ],
  ])("refuses %s", (_, attempt, error) => {
    const result = attempt();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContain(error);
  });

  it("refuses lists and objects in each other's place", () => {
    expect(changed((f) => (f.defines = []))).toMatchObject({
      errors: ["file.defines: expected an object"],
    });
    expect(changed((f) => (f.recipes = {}))).toMatchObject({
      errors: ["file.recipes: expected an array"],
    });
  });

  it("refuses expressions nested too deep, without running out of stack", () => {
    const deep = (n: number): object => {
      let e: object = { value: true };
      for (let i = 0; i < n; i++) e = { op: "not", arg: e };
      return e;
    };
    const file = (n: number) => ({
      language: 1,
      defaults: {},
      defines: {},
      recipes: [
        {
          name: "r",
          line: 1,
          status: "supported",
          when: [],
          steps: [],
          output: { v: { line: 1, value: deep(n) } },
        },
      ],
    });
    expect(load(file(60))).toMatchObject({ ok: true });
    const tooDeep = load(file(100));
    expect(tooDeep.ok).toBe(false);
    expect(JSON.stringify(tooDeep)).toContain("nested more than 64 deep");
    expect(load(file(20_000))).toMatchObject({ ok: false });
  });

  it("refuses files over the limits", () => {
    const steps = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        line: i + 1,
        op: "skip",
        words: 1,
      }));
    const recipe = (extra: object) => ({
      name: "r",
      line: 1,
      status: "supported",
      when: [],
      steps: [],
      output: {},
      ...extra,
    });
    const base = { language: 1, defaults: {}, defines: {} };
    expect(
      load({ ...base, recipes: Array.from({ length: 101 }, () => recipe({})) }),
    ).toMatchObject({
      errors: ["recipes: more than 100"],
    });
    expect(
      load({ ...base, recipes: [recipe({ steps: steps(201) })] }),
    ).toMatchObject({
      errors: ["recipes[0]: more than 200 steps"],
    });
    const chain = Object.fromEntries(
      Array.from({ length: 41 }, (_, i) => [
        `d${i}`,
        i === 0
          ? steps(1)
          : [
              { line: 1, op: "use", name: `d${i - 1}` },
              { line: 1, op: "use", name: `d${i - 1}` },
            ],
      ]),
    );
    const started = Date.now();
    expect(
      load({
        ...base,
        defines: chain,
        recipes: [recipe({ steps: [{ line: 1, op: "use", name: "d40" }] })],
      }),
    ).toMatchObject({
      errors: ["recipes[0]: more than 200 steps"],
    });
    expect(Date.now() - started).toBeLessThan(1_000);
    const nest = (depth: number): object =>
      depth === 0
        ? { line: 1, op: "skip", words: 1 }
        : { line: 1, op: "optional", steps: [nest(depth - 1)] };
    expect(
      load({ ...base, recipes: [recipe({ steps: [nest(4)] })] }),
    ).toMatchObject({ ok: true });
    expect(
      load({ ...base, recipes: [recipe({ steps: [nest(5)] })] }),
    ).toMatchObject({
      errors: ["recipes[0]: nested more than 4 levels"],
    });
    const lets = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        line: 1,
        op: "let",
        name: `v${i}`,
        expr: { value: 1 },
      }));
    expect(
      load({ ...base, recipes: [recipe({ steps: lets(51) })] }),
    ).toMatchObject({
      errors: ["recipes[0]: more than 50 variables"],
    });
    expect(
      load({
        ...base,
        defines: { d: [nest(3)] },
        recipes: [
          recipe({
            steps: [
              {
                line: 1,
                op: "optional",
                steps: [
                  {
                    line: 1,
                    op: "optional",
                    steps: [{ line: 1, op: "use", name: "d" }],
                  },
                ],
              },
            ],
          }),
        ],
      }),
    ).toMatchObject({ errors: ["recipes[0]: nested more than 4 levels"] });
  });
});
