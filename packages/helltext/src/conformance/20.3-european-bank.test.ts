import { describe, expect, it } from "vitest";

import { compiled } from "../testing/run";
import { matchIn, readExample, recipeName } from "./aurel";
import { code, example } from "./spec";

// SPEC.md 20.3: a European bank, in German, with comma decimals.
const { source, rows } = example("20.3");
const file = compiled(source!);

describe("20.3 A European bank, in German, with comma decimals", () => {
  it("has the rows these tests cover", () => {
    expect(rows).toHaveLength(1);
  });

  it("reads the message", () => {
    const [[message, result]] = rows;
    expect(readExample(file, code(message))).toEqual({
      result: "match",
      recipe: recipeName(source!),
      output: matchIn(result),
    });
  });
});
