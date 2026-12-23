import { describe, expect, it } from "vitest";

import { compiled } from "../testing/run";
import { matchIn, readExample, recipeName } from "./aurel";
import { code, codes, example } from "./spec";

// SPEC.md 20.2: a card alert, month-first, in dollars.
const { source, rows } = example("20.2");
const file = compiled(source!);
const [spent, noMark] = rows;

describe("20.2 A card alert, month-first, in dollars", () => {
  it("has the rows these tests cover", () => {
    expect(rows).toHaveLength(2);
  });

  it("reads the alert", () => {
    expect(readExample(file, code(spent[0]))).toEqual({
      result: "match",
      recipe: recipeName(source!),
      output: matchIn(spent[1]),
    });
  });

  it("can't read an amount without its mark", () => {
    const [kind, failure] = codes(noMark[1]);
    expect(kind).toBe("unreadable");
    expect(readExample(file, code(noMark[0]))).toMatchObject({
      result: "unreadable",
      failure: { message: failure },
    });
  });
});
