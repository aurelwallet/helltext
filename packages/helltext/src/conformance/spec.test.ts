import { describe, expect, it } from "vitest";

import { code, codes, example } from "./spec";

describe("reading the spec's examples", () => {
  it("finds each example's recipe and table", () => {
    for (const section of ["20.1", "20.2", "20.3", "20.4"]) {
      const { source, rows } = example(section);
      expect(source).toMatch(/^language 2\n/);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(row).toHaveLength(2);
    }
    const steps = example("20.5");
    expect(steps.source).toBeNull();
    for (const row of steps.rows) expect(row).toHaveLength(3);
  });

  it("keeps escaped pipes inside cells", () => {
    const last = example("20.5").rows.at(-1)!;
    expect(code(last[0])).toBe("/(\\d|\\w)+/");
  });

  it("reads code spans", () => {
    expect(codes("a `b` c `d`")).toEqual(["b", "d"]);
    expect(() => code("none here")).toThrow();
    expect(() => example("99.9")).toThrow();
  });
});
