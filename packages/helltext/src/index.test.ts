import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { LANGUAGE_VERSION } from "./index";

describe("helltext", () => {
  it("implements language version 2", () => {
    expect(LANGUAGE_VERSION).toBe(2);
  });

  // Checks fast-check is wired up; the engine's own properties come with it.
  it("runs property tests", () => {
    fc.assert(
      fc.property(fc.string(), (text) => text.trim() === text.trim().trim()),
    );
  });
});
