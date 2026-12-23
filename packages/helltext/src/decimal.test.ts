import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  compare,
  decimal,
  formatDecimal,
  fromNumber,
  toMinor,
} from "./decimal";
import { prepareHost } from "./host";

describe("decimals", () => {
  it("reads and writes numbers exactly", () => {
    expect(formatDecimal(decimal("3836", "10", false))).toBe("3836.10");
    expect(formatDecimal(decimal("0", "05", true))).toBe("-0.05");
    expect(formatDecimal(fromNumber(-12.5))).toBe("-12.5");
    expect(formatDecimal(fromNumber(70))).toBe("70");
    expect(formatDecimal(fromNumber(1e21))).toBe("1000000000000000000000");
    expect(formatDecimal(fromNumber(1e-7))).toBe("0.0000001");
    expect(formatDecimal(fromNumber(-2.5e-8))).toBe("-0.000000025");
    expect(formatDecimal(fromNumber(1.5e22))).toBe("15000000000000000000000");
    expect(() => fromNumber(Number.NaN)).toThrow(RangeError);
  });

  it("compares across scales", () => {
    expect(compare(fromNumber(1.5), decimal("1", "50", false))).toBe(0);
    expect(compare(fromNumber(1.4), fromNumber(1.5))).toBe(-1);
    expect(compare(fromNumber(2), fromNumber(1.99))).toBe(1);
    expect(compare(fromNumber(-2), fromNumber(1))).toBe(-1);
  });

  it("converts to minor units only when it fits", () => {
    expect(toMinor(decimal("1500", "5", false), 2)).toBe(150050n);
    expect(toMinor(decimal("1500", "505", false), 2)).toBeNull();
    expect(toMinor(decimal("1500", "", false), 0)).toBe(1500n);
  });

  it("compares like numbers", () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => {
        const x = fromNumber(a / 100);
        const y = fromNumber(b / 100);
        expect(compare(x, y)).toBe(Math.sign(a - b) as -1 | 0 | 1);
      }),
    );
  });
});

describe("prepareHost", () => {
  it("merges marks shared by currencies, longest first", () => {
    const host = prepareHost({
      currencies: [
        { code: "USD", decimals: 2, marks: ["$", "US$", "$"] },
        { code: "CAD", decimals: 2, marks: ["$"] },
      ],
    });
    expect(host.marks.map((m) => [m.folded, m.codes, m.isCode])).toEqual([
      ["usd", ["USD"], true],
      ["cad", ["CAD"], true],
      ["us$", ["USD"], false],
      ["$", ["USD", "CAD"], false],
    ]);
  });
});

describe("minor units", () => {
  it("takes zeros a currency has no use for, up to two places", () => {
    expect(toMinor(decimal("500", "00", false), 0)).toBe(500n);
    expect(toMinor(decimal("5000", "0", false), 0)).toBe(5000n);
    expect(toMinor(decimal("12", "30", false), 1)).toBe(123n);
  });

  it("refuses cents a currency doesn't have", () => {
    expect(toMinor(decimal("500", "50", false), 0)).toBeNull();
    expect(toMinor(decimal("500", "05", false), 0)).toBeNull();
  });

  it("refuses three places, which could be a thousand", () => {
    expect(toMinor(decimal("1", "000", false), 0)).toBeNull();
    expect(toMinor(decimal("12", "000", false), 2)).toBeNull();
  });

  it("still scales what fits", () => {
    expect(toMinor(decimal("12", "5", false), 2)).toBe(1250n);
    expect(toMinor(decimal("12", "", false), 2)).toBe(1200n);
  });
});
