// Where the cursor is in a recipe file. Read from the text around it, line
// by line, so it works on a file that doesn't compile yet.

export type Block = "top" | "defaults" | "body" | "output" | "stack";

const WORD = /[A-Za-z0-9_]+(?:-[A-Za-z][A-Za-z0-9_]*)*/g;
const MATCHING = new Set(["expect", "find", "capture", "skip"]);

const indent = (text: string) => /^ */.exec(text)![0].length;
const head = (text: string) => /^\s*([A-Za-z0-9_]+)/.exec(text)?.[1];
const blank = (text: string) => /^\s*(#.*)?$/.test(text);

// The block a line sits in, from the nearest lines above it that are less
// indented.
export function blockOf(lines: string[], line: number): Block {
  let width = lines[line].trim() ? indent(lines[line]) : Infinity;
  for (let i = line - 1; i >= 0; i--) {
    if (blank(lines[i]) || indent(lines[i]) >= width) continue;
    width = indent(lines[i]);
    const word = head(lines[i]);
    if (word === "output") return "output";
    if (word === "stacks") return "stack";
    if (word === "defaults") return "defaults";
    if (word === "recipe" || word === "define") return "body";
    if (width === 0) return "top";
  }
  return "top";
}

// Strings, patterns and comments blanked out, so their words and brackets
// don't count. Same length as the line, so columns still match.
export function code(text: string): string {
  return text.replace(
    /"(?:\\.|[^"\\])*"?|\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+\/[isu]*|#.*/g,
    (part) => " ".repeat(part.length),
  );
}

export type Spot =
  | { kind: "head"; block: Block }
  | { kind: "matcher" }
  | { kind: "option"; matcher: string }
  | { kind: "value" }
  | { kind: "define" }
  | { kind: "none" };

// What could be written at `column` (counted from 0) of a line.
export function spotAt(lines: string[], line: number, column: number): Spot {
  const before = code(lines[line]).slice(0, column);
  const block = blockOf(lines, line);
  if (/^\s*[A-Za-z0-9_]*$/.test(before)) return { kind: "head", block };
  const first = head(before);
  if (first === "use") return { kind: "define" };
  if (block === "output" || block === "stack") return { kind: "value" };
  if (first === "check" || first === "let") return { kind: "value" };
  if (!first || !MATCHING.has(first)) return { kind: "none" };

  const open = openCall(before);
  if (open) return { kind: "option", matcher: open };
  if (first === "capture" && !before.includes("=")) return { kind: "none" };
  return { kind: "matcher" };
}

// The name of the call whose brackets the text ends inside, if any.
function openCall(text: string): string | null {
  let depth = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === ")") depth++;
    else if (text[i] === "(") {
      if (depth === 0)
        return /([A-Za-z0-9_]+)$/.exec(text.slice(0, i))?.[1] ?? null;
      depth--;
    }
  }
  return null;
}

export type WordAt = { word: string; start: number; end: number };

export function wordAt(text: string, column: number): WordAt | null {
  for (const match of code(text).matchAll(WORD)) {
    const start = match.index;
    const end = start + match[0].length;
    if (column >= start && column <= end) return { word: match[0], start, end };
  }
  return null;
}

// The names set before `line` in its recipe or define: captures, lets and
// a pattern's named groups.
export function namesBefore(lines: string[], line: number): string[] {
  let start = line;
  while (start > 0 && !/^(recipe|define)\b/.test(lines[start])) start--;
  const names = new Set<string>();
  for (const text of lines.slice(start, line)) {
    const set = /^\s*(?:capture|let)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(text);
    if (set) names.add(set[1]);
    for (const group of text.matchAll(/\(\?<([A-Za-z_][A-Za-z0-9_]*)>/g)) {
      names.add(group[1]);
    }
  }
  return [...names];
}

export function defines(lines: string[]): string[] {
  return lines.flatMap((text) => {
    const found = /^define\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(text);
    return found ? [found[1]] : [];
  });
}
