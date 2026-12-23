import { describe, expect, it } from "vitest";

import { compiled } from "../testing/run";
import { after, matchIn, moneyIn, readExample, recipeName } from "./aurel";
import { code, codes, example } from "./spec";

// SPEC.md 20.6: a bank's confirmation, stacked on a wallet's.
const { source, rows } = example("20.6");
const file = compiled(source!);
const [withRef, withoutRef] = rows;

describe("20.6 A bank's confirmation, stacked on a wallet's", () => {
  it("has the rows these tests cover", () => {
    expect(rows).toHaveLength(2);
  });

  it("reads the confirmation, with the values of its stack", () => {
    const [plugin, ability] = codes(withRef[1].split("; ")[1]);
    expect(readExample(file, code(withRef[0]))).toEqual({
      result: "match",
      recipe: recipeName(source!),
      output: { ...matchIn(withRef[1]), note: "Via Lakeside Bank Paybill" },
      stacksOn: {
        plugin,
        ability,
        match: [
          {
            field: "sourceId",
            op: "equals",
            value: after(withRef[1], "sourceId ="),
          },
          {
            field: "amount",
            op: "equals",
            value: moneyIn(withRef[1], "amount ="),
          },
          {
            field: "payee",
            op: "contains",
            value: after(withRef[1], "payee contains"),
          },
        ],
      },
    });
  });

  it("has no stack when a value is none", () => {
    expect(withoutRef[1]).toContain("no stack");
    expect(readExample(file, code(withoutRef[0]))).toEqual({
      result: "match",
      recipe: recipeName(source!),
      output: { ...matchIn(withoutRef[1]), note: "Via Lakeside Bank Paybill" },
    });
  });
});
