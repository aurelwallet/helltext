import { describe, expect, it } from "vitest";

import { DEFAULT_NUMBER_FORMAT, parseNumberFormat } from "./number-format";

describe("number formats (6)", () => {
  it.each([
    ["1,234.56", { group: ",", decimal: ".", indian: false }],
    ["1.234,56", { group: ".", decimal: ",", indian: false }],
    ["1 234,56", { group: " ", decimal: ",", indian: false }],
    ["1'234.56", { group: "'", decimal: ".", indian: false }],
    ["1234.56", { group: null, decimal: ".", indian: false }],
    ["1234,56", { group: null, decimal: ",", indian: false }],
    ["1,23,456.78", { group: ",", decimal: ".", indian: true }],
  ])("reads %s", (example, format) => {
    expect(parseNumberFormat(example)).toEqual(format);
  });

  it("reads the default", () => {
    expect(parseNumberFormat(DEFAULT_NUMBER_FORMAT)).not.toBeNull();
  });

  it.each([
    "1,234,56",
    "1.234.56",
    "1_234.56",
    "1234",
    "1,234.5",
    "12,34.56",
    "1,23.456,78",
    "1,23,456,78",
    "one",
    "",
  ])("refuses %s", (example) => {
    expect(parseNumberFormat(example)).toBeNull();
  });
});
