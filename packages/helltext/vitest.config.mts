import { defineConfig } from "vitest/config";

// Unit tests sit beside the code (*.test.ts); src/conformance holds one test
// file per example in SPEC.md section 20; src/testing holds test helpers.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/testing/fuzz-runs.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/conformance/**", "src/testing/**"],
      reporter: ["text", "html"],
      thresholds: {
        statements: 95,
        branches: 90,
        functions: 95,
        lines: 95,
      },
    },
  },
});
