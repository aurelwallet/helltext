import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { compile } from "../compiler/compile";
import { TEST_HOST } from "../testing/host";
import { compiled, output, run } from "../testing/run";
import { checkAhead, type Contract } from "./contract";
import { read } from "./run";

// SPEC.md Appendix A.
const AUREL: Contract = [
  { name: "sourceId", type: "text", maxLength: 100 },
  { name: "type", type: "text", required: true, values: ["debit", "credit"] },
  { name: "amount", type: "money", required: true, positive: true },
  { name: "occurredAt", type: "datetime", required: true },
  { name: "payee", type: "text", maxLength: 100 },
  { name: "note", type: "text", maxLength: 500 },
  {
    name: "fee",
    type: "money",
    positive: true,
    currency: { sameAs: "amount" },
  },
  { name: "balanceAfter", type: "money", currency: { sameAs: "amount" } },
  { name: "excerpt", type: "text", maxLength: 200, cut: true },
];

const file = (...lines: string[]) =>
  compiled(["language 1", ...lines].join("\n"));
const readWith = (
  source: ReturnType<typeof file>,
  message: string,
  contract?: Contract,
) => read(source, message, { host: TEST_HOST, contract });

describe("output (14)", () => {
  it("writes each type as in section 9", () => {
    const lines = [
      "capture m = money",
      "capture d = date",
      "capture t = time(zone)",
      "capture p = phone",
      "output",
      '  label = "Acme Inc"',
      "  count = 1234.5",
      "  cost = m",
      "  day = d",
      "  clock = t",
      "  moment = datetime(d, t)",
      "  phoneNumber = p",
      "  flag = true",
      "  nothing = none",
    ];
    expect(
      output(lines, "€1,250.00 3/10/26 14:05 +02:00 +447911123456"),
    ).toEqual({
      label: "Acme Inc",
      count: 1234.5,
      cost: { amount: 125000, currency: "EUR" },
      day: "2026-10-03",
      clock: "14:05:00+02:00",
      moment: "2026-10-03T14:05:00+02:00",
      phoneNumber: "+447911123456",
      flag: true,
    });
  });

  it("writes the message, or the message up to a matcher", () => {
    const lines = [
      "output",
      "  all = message",
      '  head = message until "see" | "amount"',
      '  whole = message until "missing"',
      '  empty = message until "paid"',
    ];
    expect(output(lines, "Paid Ksh0.00.  Amount left. See more")).toEqual({
      all: "Paid Ksh0.00. Amount left. See more",
      head: "Paid Ksh0.00.",
      whole: "Paid Ksh0.00. Amount left. See more",
    });
  });
});

describe("stacks (14.2)", () => {
  const layer = (...stack: string[]) =>
    compiled(
      [
        "language 2",
        "defaults",
        '  currency "KES"',
        '  timezone "+03:00"',
        "recipe r",
        "  capture a = money",
        '  expect "to"',
        '  capture who = text until "ref" | end',
        "  optional",
        '    expect "ref"',
        "    capture ref = code(length 10)",
        "  output",
        '    type = "debit"',
        "    amount = a",
        "    payee = name(who)",
        "  stacks on safaricom send-to-paybill",
        ...stack.map((line) => `    ${line}`),
      ].join("\n"),
    );
  const contract: Contract = [
    { name: "amount", type: "money", required: true, positive: true },
  ];
  const sent = "Ksh5,000.00 to JANE ROE ref UK00000002";

  it("gives the values the base must have, written as in section 9", () => {
    const file = layer(
      "base.sourceId = ref",
      "base.amount = a",
      'base.payee contains "KCB"',
      "base.fee = a * 0 + money(10)",
      "base.occurredAt = received()",
    );
    expect(
      read(file, sent, {
        host: TEST_HOST,
        contract,
        now: new Date("2026-10-03T12:00:00Z"),
      }),
    ).toEqual({
      result: "match",
      recipe: "r",
      output: {
        type: "debit",
        amount: { amount: 500000, currency: "KES" },
        payee: "Jane Roe",
      },
      stacksOn: {
        plugin: "safaricom",
        ability: "send-to-paybill",
        match: [
          { field: "sourceId", op: "equals", value: "UK00000002" },
          {
            field: "amount",
            op: "equals",
            value: { amount: 500000, currency: "KES" },
          },
          { field: "payee", op: "contains", value: "KCB" },
          {
            field: "fee",
            op: "equals",
            value: { amount: 1000, currency: "KES" },
          },
          {
            field: "occurredAt",
            op: "equals",
            value: "2026-10-03T15:00:00+03:00",
          },
        ],
      },
    });
  });

  it("leaves the stack out when a value is none", () => {
    const file = layer("base.sourceId = ref", "base.amount = a");
    const result = readWith(file, "Ksh5,000.00 to JANE ROE");
    expect(result).toEqual({
      result: "match",
      recipe: "r",
      output: {
        type: "debit",
        amount: { amount: 500000, currency: "KES" },
        payee: "Jane Roe",
      },
    });
    expect(readWith(file, sent)).toHaveProperty("stacksOn");
  });

  it("leaves the stack out when contains has no text", () => {
    const file = layer("base.payee contains coalesce(ref, 1)");
    expect(readWith(file, sent)).toMatchObject({
      stacksOn: { match: [{ value: "UK00000002" }] },
    });
    expect(readWith(file, "Ksh5,000.00 to JANE ROE")).not.toHaveProperty(
      "stacksOn",
    );
  });

  it("gives no stack when the recipe fails", () => {
    const file = layer("base.amount = a");
    expect(readWith(file, "Ksh0.00 to JANE", contract)).toMatchObject({
      result: "unreadable",
    });
    expect(readWith(file, "JANE")).toEqual({
      result: "unreadable",
      failure: expect.objectContaining({ line: 6 }),
    });
  });

  it("gives no stack for a recipe without one", () => {
    expect(readWith(file("recipe r", "  output", '    a = "x"'), "x")).toEqual({
      result: "match",
      recipe: "r",
      output: { a: "x" },
    });
  });
});

describe("contracts (15)", () => {
  const lines = (...fields: string[]) => [
    "capture a = money",
    "output",
    ...fields.map((f) => `  ${f}`),
  ];
  const defaults = ['currency "KES"', 'timezone "+03:00"'];
  const reason = (fields: string[], contract: Contract, message = "Ksh70") => {
    const result = run(lines(...fields), message, { defaults, contract });
    return result.result === "unreadable" ? result.failure.message : result;
  };

  it("needs required fields", () => {
    expect(
      reason(["amount = a"], [{ name: "type", type: "text", required: true }]),
    ).toBe('r, output: missing required field "type"');
    expect(
      reason(["amount = a"], [{ name: "type", type: "text" }]),
    ).toMatchObject({ result: "match" });
  });

  it("checks types and values", () => {
    expect(reason(['type = "out"'], AUREL.slice(1, 2))).toBe(
      'r, output: field "type" must be one of "debit", "credit", got "out"',
    );
    expect(reason(['amount = "70"'], [{ name: "amount", type: "money" }])).toBe(
      'r, output: field "amount" must be money, got text',
    );
    expect(
      reason(['amount = "70"'], [{ name: "amount", type: "any" }]),
    ).toMatchObject({ result: "match" });
  });

  it("checks bounds in major units", () => {
    expect(
      reason(
        ["amount = -a"],
        [{ name: "amount", type: "money", positive: true }],
      ),
    ).toBe('r, output: field "amount" must be more than 0, got -70.00 KES');
    expect(
      reason(["amount = a"], [{ name: "amount", type: "money", min: 100 }]),
    ).toBe('r, output: field "amount" must be at least 100, got 70.00 KES');
    expect(reason(["n = 7"], [{ name: "n", type: "number", max: 6 }])).toBe(
      'r, output: field "n" must be at most 6, got 7',
    );
    expect(
      reason(
        ["n = 6"],
        [{ name: "n", type: "number", min: 1, max: 6, positive: true }],
      ),
    ).toMatchObject({
      result: "match",
    });
  });

  it("checks lengths, cutting where it may", () => {
    const contract: Contract = [
      { name: "short", type: "text", maxLength: 3 },
      { name: "cut", type: "text", maxLength: 3, cut: true },
    ];
    expect(reason(['short = "abcd"'], contract)).toBe(
      'r, output: field "short" must be at most 3 characters, got 4',
    );
    expect(
      reason(['short = "a😀c"', 'cut = "😀bcdef"'], contract),
    ).toMatchObject({
      result: "match",
      output: { short: "a😀c", cut: "😀bc" },
    });
  });

  it("checks currencies", () => {
    const contract: Contract = [
      { name: "amount", type: "money", currency: "KES" },
      { name: "fee", type: "money", currency: { sameAs: "amount" } },
    ];
    expect(
      reason(["amount = money(1)", 'fee = money(1, "USD")'], contract),
    ).toBe(
      'r, output: field "fee" must be in the same currency as "amount" (KES), got USD',
    );
    expect(reason(['amount = money(1, "USD")'], contract)).toBe(
      'r, output: field "amount" must be in KES, got USD',
    );
    expect(reason(['fee = money(1, "USD")'], contract)).toMatchObject({
      result: "match",
    });
  });

  it("keeps fields the contract doesn't list", () => {
    expect(
      reason(["amount = a", "extra = 1"], AUREL.slice(2, 3)),
    ).toMatchObject({
      output: { amount: { amount: 7000 }, extra: 1 },
    });
  });

  it("checks ahead quickly through defines that use each other many times", () => {
    const source = file(
      "define d0",
      "  capture m = money",
      "define d1",
      "  use d0",
      "  use d0",
      "recipe r",
      "  use d1",
      "  output",
      "    amount = m",
    );
    for (let i = 2; i <= 40; i++) {
      const use = { line: 1, op: "use" as const, name: `d${i - 1}` };
      source.defines[`d${i}`] = [use, use];
    }
    source.recipes[0].steps = [{ line: 1, op: "use", name: "d40" }];
    const started = Date.now();
    expect(checkAhead(source, AUREL)).toEqual([
      { recipe: "r", field: "type", needs: "text", found: null },
      { recipe: "r", field: "occurredAt", needs: "datetime", found: null },
    ]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("works out what +, - and * give when checking ahead", () => {
    const source = file(
      "recipe r",
      "  capture c = code",
      "  capture m = money",
      "  capture n = number",
      "  output",
      '    note = "REF " + c',
      '    type = "x" - "y"',
      "    amount = m * n",
      "    fee = m * m",
      "    balanceAfter = n + m",
      '    payee = n + "x"',
    );
    expect(checkAhead(source, AUREL)).toEqual([
      { recipe: "r", field: "type", needs: "text", found: [] },
      { recipe: "r", field: "occurredAt", needs: "datetime", found: null },
      { recipe: "r", field: "payee", needs: "text", found: [] },
      { recipe: "r", field: "fee", needs: "money", found: [] },
    ]);
  });

  it("warns ahead about missing fields and wrong types", () => {
    const source = file(
      "define tail",
      "  capture b = money",
      "recipe sent",
      "  capture code = code",
      "  capture amount = money | number",
      "  capture person = text until end",
      "  use tail",
      "  optional",
      "    let f = b * 2",
      "  either",
      "    let x = 1",
      "  or",
      "    let x = upper(person)",
      "  output",
      "    sourceId = code",
      '    type = "debit"',
      "    amount = amount",
      "    payee = x",
      "    note = coalesce(person, 1)",
      "    fee = f",
      "    excerpt = message",
      "    balanceAfter = -f",
      "    occurredAt = asDate(person)",
      "recipe other",
      "  status coming",
      "recipe third",
      "  capture /(?<a>x)/",
      "  output",
      "    type = a = a",
      "    amount = -none",
    );
    expect(checkAhead(source, AUREL)).toEqual([
      {
        recipe: "sent",
        field: "occurredAt",
        needs: "datetime",
        found: ["date"],
      },
      { recipe: "third", field: "type", needs: "text", found: ["boolean"] },
      { recipe: "third", field: "amount", needs: "money", found: [] },
      { recipe: "third", field: "occurredAt", needs: "datetime", found: null },
    ]);
  });
});

describe("results (16)", () => {
  const source = file(
    "recipe paybill",
    "  status coming",
    '  when contains "for account"',
    "recipe sent",
    '  when contains "sent"',
    '  expect "sent"',
    "  capture a = number",
    "  output",
    "    a = a",
    "recipe sent_late",
    '  when contains "sent" and not starts with "late"',
    "  capture a = text until number",
    "  capture b = number",
    "  expect end",
    "  output",
    "    a = b",
  );

  it("matches the first recipe that applies and succeeds", () => {
    expect(readWith(source, "sent 5")).toEqual({
      result: "match",
      recipe: "sent",
      output: { a: 5 },
    });
    expect(readWith(source, "x sent 5")).toEqual({
      result: "match",
      recipe: "sent_late",
      output: { a: 5 },
    });
  });

  it("is unsupported when a coming recipe applied before any supported one", () => {
    expect(readWith(source, "for account 1")).toEqual({
      result: "unsupported",
      recipe: "paybill",
    });
    expect(readWith(source, "for account, sent nothing")).toEqual({
      result: "unsupported",
      recipe: "paybill",
    });
    expect(readWith(source, "for account, sent 5")).toMatchObject({
      result: "match",
      recipe: "sent_late",
    });
  });

  it("is unreadable when supported recipes applied but none succeeded", () => {
    expect(readWith(source, "late sent x")).toMatchObject({
      result: "unreadable",
      failure: {
        recipe: "sent",
        line: 7,
        message: 'sent, line 7: expected "sent", found "late sent x"',
      },
    });
  });

  it("reports the recipe that got furthest", () => {
    expect(readWith(source, "sent x")).toMatchObject({
      failure: { message: 'sent, line 8: expected number, found "x"' },
    });
    expect(readWith(source, "x sent 5 more")).toMatchObject({
      failure: {
        message:
          'sent_late, line 15: expected the end of the message, found "more"',
      },
    });
  });

  it("is none when no recipe applied, or the message is too long", () => {
    expect(readWith(source, "hello")).toEqual({ result: "none" });
    expect(readWith(file("recipe r"), "x".repeat(2_001))).toEqual({
      result: "none",
    });
    expect(readWith(file("recipe r"), "")).toEqual({
      result: "match",
      recipe: "r",
      output: {},
    });
  });

  it("tries the next recipe when the contract fails", () => {
    const twice = file(
      "recipe a",
      "  output",
      '    type = "out"',
      "recipe b",
      "  output",
      '    type = "debit"',
    );
    expect(readWith(twice, "x", AUREL.slice(1, 2))).toMatchObject({
      result: "match",
      recipe: "b",
    });
    expect(
      readWith(
        file("recipe a", "  output", '    type = "out"'),
        "x",
        AUREL.slice(1, 2),
      ),
    ).toMatchObject({
      result: "unreadable",
      failure: { line: "output" },
    });
  });

  it("refuses files for a newer language", () => {
    const newer = { ...file("recipe r"), language: 3 };
    expect(readWith(newer, "x")).toEqual({
      result: "unreadable",
      failure: {
        recipe: null,
        line: null,
        reason: "needs a newer version",
        message: "needs a newer version",
      },
    });
  });

  it("reads a back-reference inside its own group in a look-behind", () => {
    const recipes = file(
      "recipe r",
      "  when matches /(?<=((?=\\1)a))/iu",
      "  output",
      '    type = "debit"',
    );
    expect(readWith(recipes, "ab 500")).toMatchObject({ result: "match" });
  });

  it("reads guards on the whole message", () => {
    const guards = file(
      "recipe r",
      "  when matches /^\\d/ and starts with number and contains /z$/",
      "  output",
      "    ok = true",
    );
    expect(readWith(guards, "1 abc z")).toMatchObject({ result: "match" });
    expect(readWith(guards, "a 1 z")).toEqual({ result: "none" });
  });

  it("dates messages from now in the file's zone", () => {
    const lines = ["capture d = date(year optional)", "output", "  d = d"];
    const now = new Date("2026-01-01T00:30:00Z");
    expect(
      output(lines, "31/12", {
        now,
        defaults: ['timezone "America/New_York"'],
      }),
    ).toEqual({ d: "2025-12-31" });
    expect(
      output(lines, "31/12", { now, defaults: ['timezone "+03:00"'] }),
    ).toEqual({ d: "2025-12-31" });
    expect(output(lines, "1/1", { now })).toEqual({ d: "2026-01-01" });
    expect(
      output(lines, "1/1", { now, defaults: ['timezone "America/New_York"'] }),
    ).toEqual({ d: "2025-01-01" });
  });
});

describe("every recipe and message", () => {
  const line = fc.constantFrom(
    '  expect "sent"',
    "  find money",
    "  find /\\d+/ within 3 words",
    "  capture a = money | number",
    "  capture b = text until date | end",
    "  capture c = date(year optional)",
    "  capture d = time(zone)",
    "  capture /(?<e>\\w+)/",
    "  skip word",
    "  optional",
    "    capture f = phone",
    "  either",
    "    check a > 1",
    "  or",
    "    let g = coalesce(a, 0) * 2",
    "  expect end",
    "  output",
    "    a = a",
    "    when = datetime(c, d)",
    "    excerpt = message until money",
    "    g = g if g > 0",
    "  stacks on p a",
    "    base.amount = a",
    "    base.payee contains b",
  );
  const piece = fc.constantFrom(
    "sent",
    "Ksh70.00",
    "to",
    "Ann",
    "2/10/26",
    "8:14 PM",
    "+15550109999",
    "balance",
    " ",
    ".",
    "😀",
  );
  const message = fc.oneof(
    fc.array(piece, { maxLength: 10 }).map((p) => p.join(" ")),
    fc.string({ unit: "grapheme", maxLength: 40 }),
  );

  it("gives exactly one result, never throwing", () => {
    fc.assert(
      fc.property(fc.array(line, { maxLength: 10 }), message, (lines, text) => {
        const result = compile(
          [
            "language 2",
            "defaults",
            '  currency "KES"',
            '  timezone "Africa/Nairobi"',
            "recipe r",
            ...lines,
          ].join("\n"),
        );
        if (!result.ok) return;
        const read1 = read(result.file, text, {
          host: TEST_HOST,
          contract: AUREL,
          now: new Date("2026-10-03T12:00:00Z"),
        });
        expect(["match", "unsupported", "unreadable", "none"]).toContain(
          read1.result,
        );
        if (read1.result === "match") {
          expect(JSON.parse(JSON.stringify(read1.output))).toEqual(
            read1.output,
          );
          if (read1.stacksOn) {
            expect(JSON.parse(JSON.stringify(read1.stacksOn))).toEqual(
              read1.stacksOn,
            );
            expect(read1.stacksOn.match.length).toBeGreaterThan(0);
          }
        }
        if (read1.result === "unreadable")
          expect(read1.failure.message).toMatch(/^r, (line \d+|output): /);
      }),
      { numRuns: Number(process.env.FUZZ_RUNS ?? 500) },
    );
  });
});

describe("pattern steps (17)", () => {
  // The safety check refuses these patterns, so they're put in by hand, as
  // one the check misses would be.
  const slow = (source: string, ...lines: string[]) => {
    const recipes = file(...lines);
    const swap = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(swap);
      if (value === null || typeof value !== "object") return value;
      if ("source" in value && "flags" in value) return { source, flags: "" };
      return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [key, swap(inner)]),
      );
    };
    return swap(recipes) as typeof recipes;
  };
  const message = "Ref 1234567890123456789012345678 failed";

  it("stops a find that takes too long, naming its line", () => {
    const recipes = slow(
      "(?<amt>(?:\\d{1,3},?)+\\.\\d{2})",
      "recipe r",
      "  find /(?<amt>x)/",
      "  output",
      '    type = "debit"',
    );
    const started = Date.now();
    expect(readWith(recipes, message)).toEqual({
      result: "unreadable",
      failure: {
        recipe: "r",
        line: 3,
        reason: "a pattern took too long",
        message: "r, line 3: a pattern took too long",
      },
    });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("stops a guard or an output that takes too long", () => {
    const guard = slow(
      "(?:\\d{1,3},?)+$",
      "recipe r",
      "  when matches /x/",
      "  output",
      '    type = "debit"',
    );
    expect(readWith(guard, message)).toMatchObject({
      result: "unreadable",
      failure: {
        recipe: "r",
        line: null,
        message: "r: a pattern took too long",
      },
    });
    const field = slow(
      "(?:\\d{1,3},?)+$",
      "recipe r",
      "  output",
      "    excerpt = message until /x/",
    );
    expect(readWith(field, message)).toMatchObject({
      result: "unreadable",
      failure: {
        line: "output",
        message: "r, output: a pattern took too long",
      },
    });
  });

  it("searches a long message with leading repeats within the limit", () => {
    const recipes = file(
      "recipe paid",
      "  when matches /(.+) paid to/",
      "  output",
      '    type = "debit"',
      "recipe credited",
      "  find /(.*) has been credited/",
      "  output",
      '    type = "credit"',
      "recipe upto",
      "  capture v = text until /(a|b)*z/",
      "  output",
      '    type = "credit"',
      "recipe last",
      '  expect "Received"',
      "  output",
      '    type = "debit"',
    );
    const text = `Received ${"500 from Ann ab ".repeat(125)}`.slice(0, 2_000);
    expect(readWith(recipes, text)).toMatchObject({
      result: "match",
      recipe: "last",
    });
  });

  it("shares the limit between a message's patterns", () => {
    const recipes = (count: number) =>
      slow(
        "(?:a|a?)+c",
        ...Array.from({ length: count }, (_, i) => [
          `recipe r${i}`,
          "  when matches /x/",
          "  output",
          '    type = "debit"',
        ]).flat(),
      );
    const text = `${"a".repeat(10)}b`;
    expect(readWith(recipes(5), text)).toEqual({ result: "none" });
    expect(readWith(recipes(20), text)).toMatchObject({
      result: "unreadable",
      failure: { recipe: "r9", reason: "a pattern took too long" },
    });
  });
});
