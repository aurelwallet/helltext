import { describe, expect, it, vi } from "vitest";

import { check, formatted } from "./check";

vi.mock("@aurelwallet/helltext", async (original) => {
  const engine = await original<typeof import("@aurelwallet/helltext")>();
  return {
    ...engine,
    compile: (source: string) => {
      if (source.includes("#crash")) throw new RangeError("too deep");
      return engine.compile(source);
    },
  };
});

const on = { aurelFields: true };
const off = { aurelFields: false };

describe("check", () => {
  it("marks each compile error on its word", () => {
    const source = 'language 2\nrecipe x\n  find "a\n  bogus 3\n';
    expect(check(source, on)).toEqual([
      {
        line: 2,
        start: 7,
        end: 9,
        message: "unterminated string",
        severity: "error",
      },
      {
        line: 3,
        start: 2,
        end: 7,
        message: expect.stringContaining('found "bogus"'),
        severity: "error",
      },
    ]);
  });

  it("reports a file the engine can't check, instead of stopping", () => {
    expect(check("language 2 #crash\nrecipe x", on)).toEqual([
      {
        line: 0,
        start: 0,
        end: 17,
        message: "this file can't be checked: too deep",
        severity: "error",
      },
    ]);
  });

  it("marks the last character when the error is past the line's end", () => {
    const [problem] = check("language", on);
    expect(problem).toMatchObject({ line: 0, start: 7, end: 8 });
  });

  it("finds nothing in a good file without the Aurel check", () => {
    const source =
      'language 2\nrecipe x\n  find "a"\n  output\n    note = "hi"\n';
    expect(check(source, off)).toEqual([]);
  });

  it("puts the fields Aurel needs on the recipe's line", () => {
    const source =
      'language 2\n\n# Money in.\nrecipe paid_in\n  find "a"\n  output\n    note = "hi"\n';
    const problems = check(source, on);
    expect(problems.length).toBeGreaterThan(0);
    for (const problem of problems) {
      expect(problem).toMatchObject({
        line: 3,
        start: 0,
        end: 14,
        severity: "warning",
      });
      expect(problem.message).toMatch(/^Aurel needs "\w+"/);
    }
  });
});

describe("formatted", () => {
  it("lays the file out", () => {
    expect(formatted('language 2\nrecipe x\n  find   "a"\n')).toBe(
      'language 2\n\nrecipe x\n  find "a"\n',
    );
  });

  it("leaves a file it can't read alone", () => {
    expect(formatted('language 2\nrecipe x\n  find "a\n')).toBeNull();
  });
});
