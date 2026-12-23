import * as engine from "@aurelwallet/helltext";
import { describe, expect, it } from "vitest";

import { complete, hover } from "./features";
import { DEFAULTS, FUNCTIONS, MATCHERS, STEPS } from "./help";

const FILE = [
  "language 2", // 0
  "",
  "defaults", // 2
  '  currency "KES"',
  "",
  "define tail", // 5
  "  capture balance = money",
  "",
  "recipe sent", // 8
  '  when contains "sent"',
  '  capture amount = money(marks "Ksh", currency "KES")',
  '  capture person = text until "on"',
  "  let who = upper(person)",
  "  use tail",
  "  output", // 14
  '    type = "debit"',
  "    amount = amount",
].join("\n");

const labels = (line: number, character: number) =>
  complete(FILE, line, character).map((item) => item.label);

const hoverText = (line: number, character: number) => {
  const contents = hover(FILE, line, character)?.contents;
  return contents && typeof contents === "object" && "value" in contents
    ? contents.value
    : null;
};

describe("help", () => {
  it("covers every step, matcher, option and function the engine has", () => {
    expect(Object.keys(STEPS).sort()).toEqual([...engine.STEPS].sort());
    expect(Object.keys(MATCHERS).sort()).toEqual(
      Object.keys(engine.MATCHERS).sort(),
    );
    for (const [name, options] of Object.entries(engine.MATCHERS)) {
      expect(Object.keys(MATCHERS[name].options).sort()).toEqual(
        [...options].sort(),
      );
    }
    expect(Object.keys(FUNCTIONS).sort()).toEqual(
      Object.keys(engine.FUNCTIONS).sort(),
    );
  });

  it("gives examples that compile", () => {
    const compiles = (...lines: string[]) => {
      const result = engine.compile(["language 2", ...lines].join("\n"));
      expect(result.ok ? [] : result.errors, lines.join("\n")).toEqual([]);
    };
    for (const { usage } of Object.values(DEFAULTS)) {
      compiles("defaults", `  ${usage}`, "recipe r", '  find "x"');
    }
    for (const [name, { usage, options }] of Object.entries(MATCHERS)) {
      compiles("recipe r", `  capture x = ${usage}`);
      for (const option of Object.values(options)) {
        compiles("recipe r", `  capture x = ${name}(${option.usage})`);
      }
    }
    for (const { usage } of Object.values(FUNCTIONS)) {
      compiles(
        "defaults",
        '  currency "USD"',
        "recipe r",
        `  let x = ${usage}`,
      );
    }
  });
});

describe("hover", () => {
  it("explains a step", () => {
    expect(hoverText(10, 3)).toContain("Reads something at the cursor");
  });

  it("explains a matcher and its options", () => {
    expect(hoverText(10, 20)).toContain("currency mark");
    expect(hoverText(10, 27)).toContain("Only these marks count");
    expect(hoverText(10, 40)).toContain("when the mark doesn't settle it");
  });

  it("tells a function from a matcher of the same name", () => {
    expect(hoverText(6, 22)).toContain(
      "A number with an optional currency mark",
    );
    expect(hoverText(12, 13)).toContain("A text in capitals");
  });

  it("explains defaults and top-level words", () => {
    expect(hoverText(3, 4)).toContain("The currency of amounts");
    expect(hoverText(0, 2)).toContain("version of HellText");
    expect(hoverText(14, 4)).toContain("The fields the recipe gives back");
  });

  it("links to the docs", () => {
    expect(hoverText(10, 3)).toContain(
      "https://aurelwallet.com/docs/steps#capture",
    );
  });

  it("says nothing about names, strings and comments", () => {
    expect(hover(FILE, 10, 12)).toBeNull();
    expect(hover(FILE, 9, 20)).toBeNull();
  });
});

describe("complete", () => {
  it("offers what can start a line where it is", () => {
    expect(labels(1, 0)).toEqual(["language", "defaults", "define", "recipe"]);
    expect(labels(4, 2)).toContain("timezone");
    expect(labels(9, 2)).toEqual(
      expect.arrayContaining(["capture", "find", "when", "output"]),
    );
    expect(labels(16, 4)).toEqual(
      expect.arrayContaining(["occurredAt", "payee", "fee"]),
    );
  });

  it("offers matchers, then their options", () => {
    expect(labels(10, 19)).toEqual(
      expect.arrayContaining(["money", "date", "text", "end"]),
    );
    expect(labels(10, 26)).toEqual(
      expect.arrayContaining(["marks", "currency", "negative"]),
    );
    expect(labels(10, 26)).not.toContain("caps");
  });

  it("offers functions and the names set so far", () => {
    const offered = labels(16, 13);
    expect(offered).toEqual(
      expect.arrayContaining(["upper", "received", "amount", "person", "who"]),
    );
    expect(offered).not.toContain("balance");
  });

  it("offers the file's defines after use", () => {
    expect(labels(13, 6)).toEqual(["tail"]);
  });

  it("offers nothing in a when line", () => {
    expect(labels(9, 10)).toEqual([]);
  });
});
