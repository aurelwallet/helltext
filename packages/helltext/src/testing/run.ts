import type { CompiledFile } from "../compiled";
import { compile, formatError } from "../compiler/compile";
import type { Contract } from "../runner/contract";
import { read, type Result } from "../runner/run";
import { TEST_HOST } from "./host";

export function compiled(source: string): CompiledFile {
  const result = compile(source);
  if (!result.ok) throw new Error(result.errors.map(formatError).join("\n"));
  return result.file;
}

// A file with defaults and one recipe `r` made of these lines.
export function recipeFile(
  lines: string[],
  defaults: string[] = [],
): CompiledFile {
  return compiled(
    [
      "language 1",
      ...(defaults.length
        ? ["defaults", ...defaults.map((l) => `  ${l}`)]
        : []),
      "recipe r",
      ...lines.map((l) => `  ${l}`),
    ].join("\n"),
  );
}

export type RunOptions = {
  defaults?: string[];
  contract?: Contract;
  now?: Date;
};

export function run(
  lines: string[],
  message: string,
  options: RunOptions = {},
): Result {
  return read(recipeFile(lines, options.defaults), message, {
    host: TEST_HOST,
    contract: options.contract,
    now: options.now,
  });
}

// The output of a recipe that must match.
export function output(lines: string[], message: string, options?: RunOptions) {
  const result = run(lines, message, options);
  if (result.result !== "match") {
    throw new Error(`expected a match, got ${JSON.stringify(result)}`);
  }
  return result.output;
}

// The failure message of a recipe that must fail.
export function failure(
  lines: string[],
  message: string,
  options?: RunOptions,
): string {
  const result = run(lines, message, options);
  if (result.result !== "unreadable") {
    throw new Error(`expected unreadable, got ${JSON.stringify(result)}`);
  }
  return result.failure.message;
}
