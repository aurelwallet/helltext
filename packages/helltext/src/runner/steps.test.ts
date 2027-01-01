import { describe, expect, it } from "vitest";

import { TEST_HOST } from "../testing/host";
import { compiled, failure, output } from "../testing/run";
import { read } from "./run";

// Each recipe outputs what it captured, so the tests can see it.
const out = (...names: string[]) => [
  "output",
  ...names.map((n) => `  ${n} = ${n}`),
];

describe("expect and skip (11.1, 11.4)", () => {
  it("moves past what matches at the cursor", () => {
    expect(
      output(['expect "paid"', "capture a = word", ...out("a")], "Paid Ann"),
    ).toEqual({ a: "Ann" });
    expect(
      output(
        ['skip "paid" | "sent"', "capture a = word", ...out("a")],
        "sent Ann",
      ),
    ).toEqual({ a: "Ann" });
  });

  it("takes the first alternative that matches", () => {
    expect(output(["capture a = code | word", ...out("a")], "AB12 x")).toEqual({
      a: "AB12",
    });
  });

  it("skips N words, failing if there are fewer", () => {
    expect(
      output(
        ["skip 2 words", "capture a = word", ...out("a")],
        "one two three",
      ),
    ).toEqual({ a: "three" });
    expect(failure(["skip 3 words"], "one two")).toBe(
      'r, line 3: expected 3 words, found "one two"',
    );
  });

  it("ignores text after the last step, unless it expects end", () => {
    expect(output(['expect "paid"'], "paid and more")).toEqual({});
    expect(failure(['expect "paid"', "expect end"], "paid and more")).toBe(
      'r, line 4: expected the end of the message, found "and more"',
    );
  });
});

describe("failures", () => {
  it("describe what was expected", () => {
    expect(failure(["capture a = word"], "...")).toBe(
      "r, line 3: expected a word, found the end of the message",
    );
    expect(failure(["capture a = words(2)"], "one")).toBe(
      'r, line 3: expected 2 words, found "one"',
    );
    expect(failure(["capture a = words(2..3)"], "")).toBe(
      "r, line 3: expected 2 to 3 words, found the end of the message",
    );
    expect(failure(['expect ~"confirmed" | /x/i | code'], "...")).toBe(
      'r, line 3: expected ~"confirmed" or /x/i or code, found the end of the message',
    );
    expect(failure(["expect word"], "-")).toBe(
      'r, line 3: expected a word, found "-"',
    );
  });

  it("show up to five words at the cursor", () => {
    expect(failure(["expect number"], "a b c d e f g")).toBe(
      'r, line 3: expected number, found "a b c d e"',
    );
  });
});

describe("find (11.2)", () => {
  it("finds the earliest word start where it matches", () => {
    expect(
      output(
        ["find money", "capture a = word", ...out("a")],
        "Paid $5 to Ann",
        { defaults: ['currency "USD"'] },
      ),
    ).toEqual({ a: "to" });
  });

  it("takes the earliest position across alternatives, then the first listed", () => {
    const lines = ['find "b" | "a"', "capture a = word", ...out("a")];
    expect(output(lines, "x a b c")).toEqual({ a: "b" });
    expect(
      output(['find "a b" | "a"', "capture x = word", ...out("x")], "a b c"),
    ).toEqual({ x: "c" });
    expect(
      output(['find "a" | "a b"', "capture x = word", ...out("x")], "a b c"),
    ).toEqual({ x: "b" });
  });

  it("finds patterns at any position", () => {
    expect(
      output(["find /\\d+/", "capture a = word", ...out("a")], "ab12 cd"),
    ).toEqual({ a: "cd" });
    expect(
      output(
        ['find /ref:/ | "x"', "capture a = word", ...out("a")],
        "x ref: y",
      ),
    ).toEqual({ a: "ref" });
  });

  it("searches only the next N words with within", () => {
    // 20.5: find "ref" within 2 words fails on `paid. Your ref: X1`.
    expect(failure(['find "ref" within 2 words'], "paid. Your ref: X1")).toBe(
      'r, line 3: expected "ref" within 2 words, found "paid. Your ref: X1"',
    );
    expect(
      output(
        ['find "ref" within 3 words', "capture a = word", ...out("a")],
        "paid. Your ref: X1",
      ),
    ).toEqual({ a: "X1" });
    expect(output(['find "x" within 9 words'], "a x")).toEqual({});
  });

  it("finds end", () => {
    expect(output(["find end"], "anything at all.")).toEqual({});
  });

  it("fails when nothing matches", () => {
    expect(failure(["find date"], "no dates here")).toBe(
      'r, line 3: expected date, found "no dates here"',
    );
  });
});

describe("capture (11.3)", () => {
  it("records the matcher's value", () => {
    expect(
      output(["capture a = money", ...out("a")], "Ksh70.00", {
        defaults: ['currency "KES"'],
      }),
    ).toEqual({
      a: { amount: 7000, currency: "KES" },
    });
  });

  it("captures text until a matcher, without trailing gap", () => {
    // 20.5: capture n = text until "on" at `Ann Mary on 2/10/26`.
    const lines = [
      'capture n = text until "on"',
      "capture d = word",
      ...out("n", "d"),
    ];
    expect(output(lines, "Ann Mary, on 2/10/26")).toEqual({
      n: "Ann Mary",
      d: "on",
    });
  });

  it("captures text until the earliest of several, or a pattern, or end", () => {
    expect(
      output(
        ['capture n = text until phone | "on"', ...out("n")],
        "PAUL SMITH 0700000002 on 2/10/26",
        { defaults: ['phones country "254" trunk "0"'] },
      ),
    ).toEqual({ n: "PAUL SMITH" });
    expect(
      output(["capture n = text until /\\d/", ...out("n")], "Ann B3"),
    ).toEqual({ n: "Ann B" });
    expect(
      output(["capture n = text until end", ...out("n")], "Ann Mary."),
    ).toEqual({ n: "Ann Mary" });
  });

  it("keeps the sign of a signed amount it reads up to", () => {
    const lines = [
      "capture a = text until money(signed)",
      "capture b = money(signed)",
      ...out("a", "b"),
    ];
    for (const amount of ["-$125.00", "(125.00)", "($125.00)"]) {
      expect(
        output(lines, `Your balance is ${amount} today`, {
          defaults: ['currency "USD"'],
        }),
      ).toEqual({
        a: "Your balance is",
        b: { amount: -12500, currency: "USD" },
      });
    }
    expect(
      output(
        ["capture a = text until number(signed)", ...out("a")],
        "Change -5 points",
      ),
    ).toEqual({ a: "Change" });
    expect(
      output(["capture a = text until money", ...out("a")], "Balance -$5.00", {
        defaults: ['currency "USD"'],
      }),
    ).toEqual({ a: "Balance -" });
  });

  it("reads past an amount with a code not in capitals", () => {
    const options = { defaults: ['currency "KES"'] };
    expect(
      output(
        ["capture a = text until money", "capture m = money", ...out("a", "m")],
        "Got 500 usd, now KES 20",
        options,
      ),
    ).toEqual({ a: "Got 500 usd, now", m: { amount: 2000, currency: "KES" } });
    expect(
      output(
        ["find money", "capture a = text until end", ...out("a")],
        "Got 500 usd, now KES 20 left",
        options,
      ),
    ).toEqual({ a: "left" });
  });

  it("reads a leading + from the word it starts", () => {
    const usd = { defaults: ['currency "USD"'] };
    expect(
      output(
        [
          "capture a = text until money(signed)",
          "capture b = money(signed)",
          ...out("a", "b"),
        ],
        "Refund +$125.00 today",
        usd,
      ),
    ).toEqual({ a: "Refund", b: { amount: 12500, currency: "USD" } });
    expect(
      output(
        [
          "capture a = text until number(signed)",
          "capture b = number(signed)",
          ...out("a", "b"),
        ],
        "Change +5 points",
      ),
    ).toEqual({ a: "Change", b: 5 });
  });

  it("takes a signed amount that starts before another match", () => {
    const usd = { defaults: ['currency "USD"'] };
    expect(
      output(
        ["capture a = text until number | money(signed)", ...out("a")],
        "Change -500 today",
        usd,
      ),
    ).toEqual({ a: "Change" });
    expect(
      output(
        [
          "find number | money(signed)",
          "capture a = text until end",
          ...out("a"),
        ],
        "Change -500 today",
        usd,
      ),
    ).toEqual({ a: "today" });
  });

  it("fails when the text would be empty or the end isn't found", () => {
    expect(failure(['capture n = text until "on"'], "on time")).toBe(
      'r, line 3: expected text before "on", found "on time"',
    );
    expect(failure(['capture n = text until "on"'], "Ann Mary")).toBe(
      'r, line 3: expected text before "on", found "Ann Mary"',
    );
  });

  it("captures named groups, with none for those that took no part", () => {
    // 20.5: capture /(?<c>X)?(?<d>\d+)/ at `42`.
    expect(
      output(["capture /(?<c>X)?(?<d>\\d+)/", ...out("c", "d")], "42"),
    ).toEqual({ d: "42" });
    expect(failure(["capture /(?<c>X)/"], "Y")).toBe(
      'r, line 3: expected /(?<c>X)/, found "Y"',
    );
  });

  it("replaces a variable set again", () => {
    expect(
      output(["capture a = word", "capture a = word", ...out("a")], "one two"),
    ).toEqual({ a: "two" });
  });

  it("gives none for a pattern's group 1 that took no part", () => {
    expect(output(["capture a = /(x)?\\d/", ...out("a")], "5")).toEqual({});
  });
});

describe("optional (11.5)", () => {
  it("keeps what it read when every step succeeds", () => {
    expect(
      output(
        [
          "optional",
          "  capture p = phone",
          "capture a = word",
          ...out("p", "a"),
        ],
        "+15550109999 Ann",
      ),
    ).toEqual({
      p: "+15550109999",
      a: "Ann",
    });
  });

  it("puts the cursor and variables back when a step fails", () => {
    // 20.5: optional + capture p = phone at `Ann on 2/10/26`.
    const lines = [
      "capture a = word",
      "optional",
      "  capture a = word",
      "  capture p = phone",
      "capture b = word",
      ...out("a", "p", "b"),
    ];
    expect(output(lines, "Ann on 2/10/26")).toEqual({ a: "Ann", b: "on" });
  });
});

describe("either (11.6)", () => {
  const lines = [
    "either",
    '  expect "paid"',
    "  capture a = money",
    "or",
    '  expect "sent"',
    "  capture a = word",
    ...out("a"),
  ];

  it("runs the first branch that succeeds", () => {
    expect(output(lines, "paid $5", { defaults: ['currency "USD"'] })).toEqual({
      a: { amount: 500, currency: "USD" },
    });
    expect(output(lines, "sent Ann")).toEqual({ a: "Ann" });
  });

  it("puts things back between branches", () => {
    const back = [
      "either",
      "  capture a = word",
      "  expect end",
      "or",
      "  capture b = word",
      ...out("a", "b"),
    ];
    expect(output(back, "one two")).toEqual({ b: "one" });
  });

  it("reports the branch that got furthest", () => {
    expect(failure(lines, "paid nothing")).toBe(
      'r, line 5: expected money, found "nothing"',
    );
    expect(failure(lines, "nothing")).toBe(
      'r, line 4: expected "paid", found "nothing"',
    );
  });
});

describe("check, let and use (11.7–11.9)", () => {
  it("checks a condition", () => {
    // 20.5: check words(n) 1..6 with n = none fails.
    expect(
      failure(["optional", "  capture n = code", "check words(n) 1..6"], "..."),
    ).toBe(
      "r, line 5: expected the check to be true, found the end of the message",
    );
    expect(
      output(["capture n = words(1..9)", "check words(n) 1..6"], "Ann Mary"),
    ).toEqual({});
    expect(failure(["capture n = number", "check n"], "5")).toBe(
      "r, line 4: expected the check to be true, found the end of the message",
    );
  });

  it("sets a variable, or none when it can't be worked out", () => {
    expect(
      output(
        [
          "capture n = number",
          "let m = n * 2",
          "let bad = n + true",
          ...out("m", "bad"),
        ],
        "21",
      ),
    ).toEqual({ m: 42 });
  });

  it("runs a define's steps in place", () => {
    const file = compiled(
      [
        "language 1",
        "defaults",
        '  currency "KES"',
        "define tail",
        "  optional",
        '    find "balance"',
        "    capture balance = money",
        "recipe r",
        "  capture a = money",
        "  use tail",
        "  output",
        "    a = a",
        "    balance = balance",
      ].join("\n"),
    );
    expect(
      read(file, "Ksh5 sent. Balance Ksh10", { host: TEST_HOST }),
    ).toMatchObject({
      output: { a: { amount: 500 }, balance: { amount: 1000 } },
    });
    expect(read(file, "Ksh5 sent.", { host: TEST_HOST })).toMatchObject({
      output: { a: { amount: 500 } },
    });
  });
});
