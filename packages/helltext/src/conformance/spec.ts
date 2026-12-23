import { readFileSync } from "node:fs";
import { join } from "node:path";

// Reads an example of SPEC.md section 20: its recipe file, and its table,
// one array of cells per row. The tests take messages from here, so the
// spec and the tests can't drift apart.

const SPEC = readFileSync(join(__dirname, "../../SPEC.md"), "utf8");

export type Example = { source: string | null; rows: string[][] };

function cells(line: string): string[] {
  return line
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

export function example(section: string): Example {
  return part(`### ${section} `);
}

// A part of the spec, from its heading to the next.
export function part(heading: string): Example {
  const start = SPEC.indexOf(`\n${heading}`);
  if (start === -1) throw new Error(`no part ${heading}`);
  const rest = SPEC.slice(start + 1);
  const end = rest.slice(4).search(/\n(?:### |## |---)/);
  const body = end === -1 ? rest : rest.slice(0, end + 4);
  const source = /```\n([\s\S]*?)```/.exec(body)?.[1] ?? null;
  const table = body.split("\n").filter((line) => line.startsWith("|"));
  return { source, rows: table.slice(2).map(cells) };
}

// The text of each `code` span in a cell.
export function codes(cell: string): string[] {
  return [...cell.matchAll(/`([^`]*)`/g)].map((m) => m[1]);
}

export function code(cell: string): string {
  const [first] = codes(cell);
  if (first === undefined) throw new Error(`no code in ${cell}`);
  return first;
}
