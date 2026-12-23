import { describe, expect, it } from "vitest";

import { compile } from "../compiler/compile";
import { normalise } from "../message";
import { run } from "../testing/run";
import { after, moneyIn } from "./aurel";
import { code, codes, example } from "./spec";

// SPEC.md 20.5: steps and matchers, each row on its own, with no defaults
// unless it says otherwise.
const { rows } = example("20.5");

type Check = (steps: string, at: string, result: string) => void;

// Runs steps on a message and gives the output of `outputs`.
function outputOf(
  lines: string[],
  message: string,
  outputs: string[],
  defaults?: string[],
) {
  const result = run(
    [...lines, "output", ...outputs.map((name) => `  ${name} = ${name}`)],
    message,
    {
      defaults,
    },
  );
  if (result.result !== "match")
    throw new Error(`expected a match, got ${JSON.stringify(result)}`);
  return result.output;
}

// The row's steps fail at the first of them.
const fails: Check = (steps, at, result) => {
  expect(result).toMatch(/^fails/);
  expect(run([code(steps)], code(at))).toMatchObject({
    result: "unreadable",
    failure: { line: 3 },
  });
};

// `capture x = …` gives the value written in the result.
function captures(value: (result: string) => unknown): Check {
  return (steps, at, result) => {
    const step = code(steps);
    const name = /^capture (\w+) =/.exec(step)![1];
    expect(outputOf([step], code(at), [name])).toEqual({
      [name]: value(result),
    });
  };
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// "3 October 2026" as an output date.
function dateIn(result: string): string {
  const [, day, month, year] = /^(\d+) (\w+) (\d{4})/.exec(result)!;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(MONTHS.indexOf(month) + 1)}-${pad(Number(day))}`;
}

// "14:05+03:00" as an output time.
function timeIn(result: string): string {
  const [, clock, zone = ""] = /^(\d{2}:\d{2})(.*)$/.exec(result)!;
  return `${clock}:00${zone}`;
}

// Named groups in a result: "`c` = `X`, `w` = `Y`", or "`c` is `none`".
function groupsIn(result: string): Record<string, string> {
  const groups: Record<string, string> = {};
  for (const [, name, value] of result.matchAll(/`(\w+)` = `([^`]*)`/g))
    groups[name] = value;
  return groups;
}

const CASES: { steps: string; at: string; check: Check }[] = [
  {
    steps: '`expect "sent to"`',
    at: "`sent  To Ann`",
    check: (steps, at, result) => {
      const words = code(steps).replace(/^expect /, "");
      expect(outputOf([`capture m = ${words}`], code(at), ["m"])).toEqual({
        m: normalise(after(result, "matches")),
      });
    },
  },
  { steps: '`expect "paid"`', at: "`paidup`", check: fails },
  {
    steps: '`find "ref" within 2 words`',
    at: "`paid. Your ref: X1`",
    check: fails,
  },
  {
    steps: '`capture n = text until "on"`',
    at: "`Ann Mary on 2/10/26`",
    check: (steps, at, result) => {
      const [name, value, next] = codes(result);
      expect(result).toContain("cursor before");
      expect(
        outputOf([code(steps), `expect "${next}"`], code(at), [name]),
      ).toEqual({ [name]: value });
    },
  },
  {
    steps: "`optional` + `capture p = phone`",
    at: "`Ann on 2/10/26`",
    check: (steps, at, result) => {
      expect(result).toBe("`p` is `none`; cursor unchanged");
      const [, step] = codes(steps);
      const message = code(at);
      expect(
        outputOf(["optional", `  ${step}`, "capture next = word"], message, [
          "p",
          "next",
        ]),
      ).toEqual({
        next: message.split(" ")[0],
      });
    },
  },
  {
    steps: '`capture a = money(currency "KES")`',
    at: "`Ksh1,500.5`",
    check: captures((r) => moneyIn(r)),
  },
  {
    steps: '`capture a = money(currency "USD")`',
    at: "`$1,50.00`",
    check: fails,
  },
  { steps: "`capture a = money`", at: "`$12.50`", check: fails },
  {
    steps: '`capture a = money(currency "USD")`',
    at: "`$12.50`",
    check: captures((r) => moneyIn(r)),
  },
  {
    steps: '`capture a = money(format "1.234,56")`',
    at: "`1.234,56 €`",
    check: captures((r) => moneyIn(r)),
  },
  {
    steps: '`capture a = money(format "1,23,456.78")`',
    at: "`₹1,23,456.78`",
    check: captures((r) => moneyIn(r)),
  },
  {
    steps: '`capture a = money(signed, currency "USD")`',
    at: "`(25.00)`",
    check: captures((r) => moneyIn(r)),
  },
  { steps: "`capture d = date`", at: "`31/2/27`", check: fails },
  { steps: "`capture d = date`", at: "`2026-10-03`", check: captures(dateIn) },
  {
    steps: "`capture d = date`",
    at: "`Fri, 3rd Oct 2026`",
    check: captures(dateIn),
  },
  { steps: "`capture t = time`", at: "`12:05 AM`", check: captures(timeIn) },
  {
    steps: "`capture t = time(zone)`",
    at: "`14:05 GMT+3`",
    check: captures(timeIn),
  },
  {
    steps: "`capture p = phone`",
    at: "`+1 (555) 010-9999`",
    check: captures(code),
  },
  { steps: "`capture p = phone`", at: "`0700000002`", check: fails },
  {
    steps: "`check words(n) 1..6` with `n` = `none`",
    at: "",
    check: (steps, _, result) => {
      expect(result).toBe("fails");
      // n is set only by a step that doesn't happen.
      const lines = ["optional", "  capture n = code", code(steps)];
      expect(run(lines, "")).toMatchObject({
        result: "unreadable",
        failure: { line: 5 },
      });
    },
  },
  {
    steps: "`capture /(?<c>[A-Z0-9]{10}) (?<w>\\w+)/`",
    at: "`UJ00000001 Confirmed.`",
    check: (steps, at, result) => {
      expect(outputOf([code(steps)], code(at), ["c", "w"])).toEqual(
        groupsIn(result),
      );
    },
  },
  {
    steps: "`capture /(?<c>X)?(?<d>\\d+)/`",
    at: "`42`",
    check: (steps, at, result) => {
      expect(result).toContain("`c` is `none`");
      expect(outputOf([code(steps)], code(at), ["c", "d"])).toEqual(
        groupsIn(result),
      );
    },
  },
  {
    steps: "`find /(?<=ref:\\s?)\\w+/i`",
    at: "`paid. Your Ref: FT26ABC`",
    check: (steps, at, result) => {
      const past = after(result, "moves past");
      expect(code(at).endsWith(past)).toBe(true);
      expect(outputOf([code(steps), "expect end"], code(at), [])).toEqual({});
    },
  },
  {
    steps: '`let a = asMoney("€1.234,50")` with `numbers "1.234,56"`',
    at: "",
    check: (steps, _, result) => {
      const [step, defaults] = codes(steps);
      expect(outputOf([step], "x", ["a"], [defaults])).toEqual({
        a: moneyIn(result),
      });
    },
  },
  {
    steps: '`let a = asMoney("about 1500")`',
    at: "",
    check: (steps, _, result) => {
      expect(result).toBe("`none`");
      expect(outputOf([code(steps)], "x", ["a"])).toEqual({});
    },
  },
  ...["`/(a+)+b/`", "`/.*.*=/`", "`/(\\d|\\w)+/`"].map((pattern) => ({
    steps: `a recipe with ${pattern}`,
    at: "",
    check: (steps: string, _: string, result: string) => {
      const reason = /^doesn't compile: (.*)$/.exec(result)![1];
      const compiled = compile(
        ["language 1", "recipe r", `  expect ${code(steps)}`].join("\n"),
      );
      expect(compiled).toMatchObject({
        ok: false,
        errors: [{ line: 3, message: reason }],
      });
    },
  })),
];

describe("20.5 Steps and matchers", () => {
  it("covers every row of the table, in order", () => {
    expect(rows.map(([steps, at]) => ({ steps, at }))).toEqual(
      CASES.map(({ steps, at }) => ({ steps, at })),
    );
  });

  it.each(
    rows.map(
      (row, index) =>
        [`${row[0]} at ${row[1] || "nothing"}`, row, CASES[index]] as const,
    ),
  )("%s", (_, [steps, at, result], { check }) => {
    check(steps, at, result);
  });
});
