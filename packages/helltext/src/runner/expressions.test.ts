import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { output } from "../testing/run";
import { zoneOffset } from "./zone";

// The value of an expression, after steps that set variables from the
// message: the output field `v`, or undefined for none.
function value(
  expr: string,
  options: { steps?: string[]; message?: string; defaults?: string[] } = {},
) {
  return output(
    [...(options.steps ?? []), "output", `  v = ${expr}`],
    options.message ?? "x",
    {
      defaults: options.defaults,
    },
  ).v;
}

const KES = ['currency "KES"'];
const money = (expr: string, steps: string[] = [], message = "x") =>
  value(expr, { steps, message, defaults: KES });

describe("literals and variables (13.1)", () => {
  it("reads literals", () => {
    expect(value('"EUR"')).toBe("EUR");
    expect(value("10.5")).toBe(10.5);
    expect(value("-3")).toBe(-3);
    expect(value("true")).toBe(true);
    expect(value("none")).toBeUndefined();
  });
});

describe("received (13.3)", () => {
  const at = new Date("2026-10-06T08:22:41+00:00");
  const received = (defaults: string[] = []) =>
    output(["output", "  v = received()"], "x", { defaults, now: at }).v;

  it("is when the message arrived, in the timezone default", () => {
    expect(received(['timezone "+03:00"'])).toBe("2026-10-06T11:22:41+03:00");
    expect(received(['timezone "Europe/Berlin"'])).toBe(
      "2026-10-06T10:22:41+02:00",
    );
  });

  it("is in UTC without one", () => {
    expect(received()).toBe("2026-10-06T08:22:41+00:00");
  });

  it("compares with other datetimes", () => {
    const later = output(
      [
        "capture d = date",
        "output",
        '  v = received() > datetime(d, time("9:00"))',
      ],
      "5/10/2026",
      { defaults: ['timezone "+03:00"', "dates day-first"], now: at },
    ).v;
    expect(later).toBe(true);
  });
});

describe("operators (13.2)", () => {
  it("does exact decimal arithmetic", () => {
    expect(value("0.1 + 0.2")).toBe(0.3);
    expect(value("1.5 * 3 - 0.5")).toBe(4);
    expect(value("-(2 - 5)")).toBe(3);
  });

  it("combines money and numbers in major units", () => {
    const steps = ["capture a = money"];
    expect(money("a + 1", steps, "Ksh70.00")).toEqual({
      amount: 7100,
      currency: "KES",
    });
    expect(money("a * 2", steps, "Ksh70.00")).toEqual({
      amount: 14000,
      currency: "KES",
    });
    expect(money("2 * a", steps, "Ksh70.00")).toEqual({
      amount: 14000,
      currency: "KES",
    });
    expect(money("a - a", steps, "Ksh70.00")).toEqual({
      amount: 0,
      currency: "KES",
    });
    expect(money("-a", steps, "Ksh70.00")).toEqual({
      amount: -7000,
      currency: "KES",
    });
    expect(money("a > 0", steps, "Ksh70.00")).toBe(true);
    expect(money("a = 70", steps, "Ksh70.00")).toBe(true);
    expect(money("a 1..100", steps, "Ksh70.00")).toBe(true);
  });

  it("rounds money to the minor unit, half away from zero", () => {
    const steps = ["capture a = money"];
    expect(money("a * 0.005", steps, "Ksh1.00")).toEqual({
      amount: 1,
      currency: "KES",
    });
    expect(money("a * 0.004", steps, "Ksh1.00")).toEqual({
      amount: 0,
      currency: "KES",
    });
    expect(money("-a * 0.005", steps, "Ksh1.00")).toEqual({
      amount: -1,
      currency: "KES",
    });
  });

  it("refuses money of two currencies, and money times money", () => {
    const steps = ["capture a = money", "capture b = money"];
    expect(money("a + b", steps, "Ksh5 US$5")).toBeUndefined();
    expect(money("a < b", steps, "Ksh5 US$5")).toBeUndefined();
    expect(money("a = b", steps, "Ksh5 US$5")).toBe(false);
    expect(money("a * a", ["capture a = money"], "Ksh5")).toBeUndefined();
  });

  it("compares numbers, dates, times and datetimes", () => {
    expect(value("2 < 10")).toBe(true);
    expect(value("2 >= 2")).toBe(true);
    expect(value("2 > 2")).toBe(false);
    expect(value("2 <= 1")).toBe(false);
    const dates = ["capture a = date", "capture b = date"];
    expect(value("a < b", { steps: dates, message: "1/2/26 3/2/26" })).toBe(
      true,
    );
    expect(value("a = b", { steps: dates, message: "1/2/26 01/02/2026" })).toBe(
      true,
    );
    const times = ["capture a = time(zone)", "capture b = time(zone)"];
    expect(value("a < b", { steps: times, message: "10:00 11:00" })).toBe(true);
    expect(
      value("a = b", { steps: times, message: "10:00 UTC 13:00 +03:00" }),
    ).toBe(true);
    expect(
      value("a < b", { steps: times, message: "10:00 UTC 13:00" }),
    ).toBeUndefined();
    const datetimes = [
      "capture d = date",
      "capture t = time(zone)",
      "capture u = time(zone)",
      "let a = datetime(d, t)",
      "let b = datetime(d, u)",
    ];
    expect(
      value("a = b", {
        steps: datetimes,
        message: "1/2/26 10:00 UTC 11:00 +01:00",
      }),
    ).toBe(true);
    expect(
      value("a > b", {
        steps: datetimes,
        message: "1/2/26 10:00 UTC 10:00 +01:00",
      }),
    ).toBe(true);
    expect(value('"a" < "b"')).toBeUndefined();
  });

  it("joins text with +, and nothing else", () => {
    expect(value('"MPESA REF: " + "UJ00000001"')).toBe("MPESA REF: UJ00000001");
    expect(
      value('"Ref " + c + "."', {
        steps: ["capture c = code"],
        message: "AB12",
      }),
    ).toBe("Ref AB12.");
    expect(value('"a" - "b"')).toBeUndefined();
    expect(value('"a" * "b"')).toBeUndefined();
    expect(value('"a" + 1')).toBeUndefined();
    expect(value('1 + "a"')).toBeUndefined();
  });

  it("compares values of different types as unequal", () => {
    expect(value('1 = "1"')).toBe(false);
    expect(value('1 != "1"')).toBe(true);
    expect(value("true = true")).toBe(true);
    expect(value('"a" = "a"')).toBe(true);
    expect(value('"a" = "A"')).toBe(false);
  });

  it("checks ranges and lists", () => {
    expect(value("3 1..6")).toBe(true);
    expect(value("7 1..6")).toBe(false);
    expect(value('"x" 1..6')).toBeUndefined();
    expect(value('"b" in ["a", "b"]')).toBe(true);
    expect(value('2 in ["2", 3]')).toBe(false);
    expect(value("none in [none]")).toBeUndefined();
  });

  it("does logic on booleans only", () => {
    expect(value("true and false")).toBe(false);
    expect(value("true or false")).toBe(true);
    expect(value("not false")).toBe(true);
    expect(value("not 1")).toBeUndefined();
    expect(value("1 and true")).toBeUndefined();
    expect(value('-"x"')).toBeUndefined();
  });
});

describe("none (13.4)", () => {
  it("makes operators none, except = and !=", () => {
    expect(value("none + 1")).toBeUndefined();
    expect(value("none and true")).toBeUndefined();
    expect(value("not none")).toBeUndefined();
    expect(value("-none")).toBeUndefined();
    expect(value("none 1..2")).toBeUndefined();
    expect(value("none = none")).toBe(true);
    expect(value("none = 1")).toBe(false);
    expect(value("none != 1")).toBe(true);
  });

  it("makes functions none, except coalesce", () => {
    expect(value("upper(none)")).toBeUndefined();
    expect(value('coalesce(none, "b", "c")')).toBe("b");
    expect(value("coalesce(none, none)")).toBeUndefined();
  });

  it("leaves a field out when its if is none or false", () => {
    const lines = [
      "output",
      "  a = 1 if none",
      "  b = 1 if false",
      "  c = 1 if true",
      "  d = 1 if 5",
    ];
    expect(output(lines, "x")).toEqual({ c: 1 });
  });
});

describe("functions (13.3)", () => {
  it.each([
    ['words("Paul  Smith, Jr.")', 3],
    ['letters("a1 b2 é")', 3],
    ['digits("a1 b2 ٣")', 3],
    ['length("a😀b")', 3],
    ['caps("ABC 1")', true],
    ['caps("AbC")', false],
    ['caps("123")', true],
    ['upper("straße")', "STRASSE"],
    ['lower("ABC")', "abc"],
    ['trim("  a b  ")', "a b"],
    ['name("JANE  DOE")', "Jane Doe"],
    ['name("paul SMITH")', "Paul Smith"],
    ['name("élodie")', "Élodie"],
    ['name("EXAMPLE-TOWN ROAD")', "Example-Town Road"],
    ['name("mary-jane o-")', "Mary-Jane O-"],
    ['name("EXAMPLE CO  JaneAnn")', "Example Co JaneAnn"],
    ['name("mcDonald mARY")', "McDonald Mary"],
    ['name("JAMES DOE (BROWN) LTD")', "James Doe (Brown) Ltd"],
    ['name("2ND FLOOR")', "2nd Floor"],
    ['replace("a-b-c", "-", " ")', "a b c"],
    ['replace("abc", "", "x")', "abc"],
    ['time("00:00")', "00:00:00"],
    ['time("2:05 PM")', "14:05:00"],
    ['time("nope")', undefined],
    ['asNumber("1,234.5")', 1234.5],
    ['asNumber("about 1")', undefined],
    ['asDate("03/10/2026")', "2026-10-03"],
    ['asDate("10/03/2026", "month-first")', "2026-10-03"],
    ['asTime("8:14 PM", "12h")', "20:14:00"],
    ['asTime("20:14", "12h")', undefined],
    ['asPhone("+1 (555) 010-9999")', "+15550109999"],
    ['asPhone("12")', undefined],
    ["upper(1)", undefined],
    ['replace("a", 1, "b")', undefined],
  ])("%s", (expr, expected) => {
    expect(value(expr)).toEqual(expected);
  });

  it("refuses orders and clocks it doesn't know", () => {
    const steps = ["capture o = word"];
    expect(
      value('asDate("3/10/26", o)', { steps, message: "dmy" }),
    ).toBeUndefined();
    expect(
      value('asTime("8:14", o)', { steps, message: "13h" }),
    ).toBeUndefined();
    expect(
      value('asMoney("5", o)', { steps: ["capture o = number"], message: "5" }),
    ).toBeUndefined();
  });

  it("reads money from numbers and text", () => {
    expect(value("money(12.5)", { defaults: KES })).toEqual({
      amount: 1250,
      currency: "KES",
    });
    expect(value('money(12.5, "USD")')).toEqual({
      amount: 1250,
      currency: "USD",
    });
    expect(value("money(12.5)")).toBeUndefined();
    expect(value('money("12")', { defaults: KES })).toBeUndefined();
    expect(value('money(1, "XYZ")')).toBeUndefined();
    // 20.5: asMoney("€1.234,50") with numbers "1.234,56" is 123450 EUR.
    expect(
      value('asMoney("€1.234,50")', { defaults: ['numbers "1.234,56"'] }),
    ).toEqual({
      amount: 123450,
      currency: "EUR",
    });
    // 20.5: asMoney("about 1500") is none.
    expect(value('asMoney("about 1500")', { defaults: KES })).toBeUndefined();
    expect(value('asMoney(" 1500 ", "USD")')).toEqual({
      amount: 150000,
      currency: "USD",
    });
    expect(value('asMoney("$5")', { defaults: ['currency "CAD"'] })).toEqual({
      amount: 500,
      currency: "CAD",
    });
  });

  it("builds datetimes in the time's zone, the given zone, or the default", () => {
    const steps = ["capture d = date", "capture t = time(zone)"];
    const at = (expr: string, message: string, defaults?: string[]) =>
      value(expr, { steps, message, defaults });
    expect(at("datetime(d, t)", "3/10/26 14:05 +02:00")).toBe(
      "2026-10-03T14:05:00+02:00",
    );
    expect(
      at("datetime(d, t)", "3/10/26 14:05", ['timezone "Africa/Nairobi"']),
    ).toBe("2026-10-03T14:05:00+03:00");
    expect(at('datetime(d, t, "Europe/Berlin")', "3/10/26 14:05 UTC")).toBe(
      "2026-10-03T14:05:00+02:00",
    );
    expect(at('datetime(d, t, "-05:30")', "3/10/26 14:05")).toBe(
      "2026-10-03T14:05:00-05:30",
    );
    expect(at("datetime(d, t)", "3/10/26 14:05")).toBeUndefined();
    expect(
      value("datetime(d, t, z)", {
        steps: [...steps, "capture z = word"],
        message: "3/10/26 14:05 Nowhere/City",
      }),
    ).toBeUndefined();
    expect(at("datetime(t, d)", "3/10/26 14:05 UTC")).toBeUndefined();
    expect(at("datetime(d, t, 3)", "3/10/26 14:05 UTC")).toBeUndefined();
  });
});

describe("time zones", () => {
  const local = (
    year: number,
    month: number,
    day: number,
    hour: number,
    minute = 0,
  ) => ({
    year,
    month,
    day,
    hour,
    minute,
    second: 0,
  });

  it("gives each zone's offset on the day", () => {
    expect(zoneOffset("America/New_York", local(2026, 10, 3, 14))).toBe(-240);
    expect(zoneOffset("America/New_York", local(2026, 1, 3, 14))).toBe(-300);
    expect(zoneOffset("Europe/London", local(2026, 10, 3, 0))).toBe(60);
    expect(zoneOffset("Asia/Kolkata", local(2026, 10, 3, 0))).toBe(330);
    expect(zoneOffset("UTC", local(2026, 10, 3, 0))).toBe(0);
    expect(zoneOffset("+03:00", local(2026, 10, 3, 0))).toBe(180);
    expect(zoneOffset("Not/AZone", local(2026, 10, 3, 0))).toBeNull();
  });

  it("takes the first offset for a time that happens twice", () => {
    // Clocks go back at 2:00 on 1 November 2026 in New York.
    expect(zoneOffset("America/New_York", local(2026, 11, 1, 1, 30))).toBe(
      -240,
    );
  });

  it("takes the offset from before a skipped time", () => {
    // Clocks go forward at 2:00 on 8 March 2026 in New York.
    expect(zoneOffset("America/New_York", local(2026, 3, 8, 2, 30))).toBe(-300);
  });

  it("gives an offset that puts the local time back where it was", () => {
    fc.assert(
      fc.property(
        fc.date({
          min: new Date("1990-01-01"),
          max: new Date("2040-01-01"),
          noInvalidDate: true,
        }),
        fc.constantFrom(
          "Europe/Berlin",
          "America/Los_Angeles",
          "Australia/Sydney",
          "Africa/Nairobi",
        ),
        (date, zone) => {
          const parts = Object.fromEntries(
            new Intl.DateTimeFormat("en-US", {
              timeZone: zone,
              hourCycle: "h23",
              year: "numeric",
              month: "numeric",
              day: "numeric",
              hour: "numeric",
              minute: "numeric",
              second: "numeric",
            })
              .formatToParts(date)
              .filter((p) => p.type !== "literal")
              .map((p) => [p.type, Number(p.value)]),
          );
          const offset = zoneOffset(
            zone,
            parts as Parameters<typeof zoneOffset>[1],
          )!;
          const asUtc = Date.UTC(
            parts.year,
            parts.month - 1,
            parts.day,
            parts.hour,
            parts.minute,
            parts.second,
          );
          const instant = asUtc - offset * 60_000;
          // Either this instant, or the other time the clock showed it.
          const seconds = Math.floor(date.getTime() / 1000) * 1000;
          expect(Math.abs(instant - seconds) % 3_600_000).toBe(0);
        },
      ),
    );
  });
});

describe("limits on made values (17)", () => {
  it("has no value for a number past 40 digits", () => {
    const steps = ["let a = 99999999999", "let b = a * a"];
    expect(value("b", { steps })).toBe(9999999999800000000001);
    expect(value("b * b", { steps })).toBeUndefined();
  });

  it("has no value for text past 10,000 characters", () => {
    const steps = [
      'let t = "aaaaaaaaaa"',
      'let h = replace(t, "a", t)',
      'let k = replace(h, "a", t)',
      'let m = replace(k, "a", t)',
      'let n = replace(m, "a", t)',
    ];
    expect(String(value("k", { steps })).length).toBe(1_000);
    expect(String(value("m", { steps })).length).toBe(10_000);
    expect(value("n", { steps })).toBeUndefined();
    expect(value("m + t", { steps })).toBeUndefined();
    expect(String(value("k + k", { steps })).length).toBe(2_000);
  });

  it("stops a recipe that keeps doubling", () => {
    const steps = ['let t = "ab"'];
    for (let i = 0; i < 40; i++)
      steps.push(
        `let t${i} = ${i ? `t${i - 1}` : "t"} + ${i ? `t${i - 1}` : "t"}`,
      );
    expect(value("t39", { steps })).toBeUndefined();
  });
});
