import { checkAhead, compile, format } from "@aurelwallet/helltext";
import { AUREL_CONTRACT, aurelWarning } from "@aurelwallet/plugin-kit/aurel";

export type Problem = {
  line: number;
  start: number;
  end: number;
  message: string;
  severity: "error" | "warning";
};

export type Options = { aurelFields: boolean };

// A compile error points at one column. The mark covers the word there, or
// the last character when it's past the end of the line.
function span(text: string, column: number): { start: number; end: number } {
  const at = Math.min(Math.max(column - 1, 0), text.length);
  const word = /^\S+/.exec(text.slice(at))?.[0].length ?? 0;
  if (word > 0) return { start: at, end: at + word };
  return { start: Math.max(at - 1, 0), end: Math.max(at, 1) };
}

function recipeLine(lines: string[], recipe: string): number {
  const found = lines.findIndex((text) =>
    new RegExp(`^recipe\\s+${recipe}\\s*(#.*)?$`).test(text),
  );
  return Math.max(found, 0);
}

// Lines and columns count from 0, as editors do. A file the engine can't
// check gets one problem, so the server carries on.
export function check(source: string, options: Options): Problem[] {
  try {
    return problems(source, options);
  } catch (error) {
    return [
      {
        line: 0,
        start: 0,
        end: source.split(/\r?\n/, 1)[0].length,
        message: `this file can't be checked: ${(error as Error).message}`,
        severity: "error",
      },
    ];
  }
}

function problems(source: string, options: Options): Problem[] {
  const lines = source.split(/\r?\n/);
  const result = compile(source);
  if (!result.ok) {
    return result.errors.map((error) => {
      const line = Math.min(error.line - 1, lines.length - 1);
      return {
        line,
        ...span(lines[line] ?? "", error.column),
        message: error.message,
        severity: "error",
      };
    });
  }
  if (!options.aurelFields) return [];
  return checkAhead(result.file, AUREL_CONTRACT).map((warning) => {
    const line = recipeLine(lines, warning.recipe);
    return {
      line,
      start: 0,
      end: lines[line]?.length ?? 0,
      message: aurelWarning(warning),
      severity: "warning",
    };
  });
}

// Null when the file can't be read far enough to lay out.
export function formatted(source: string): string | null {
  try {
    return format(source);
  } catch {
    return null;
  }
}
