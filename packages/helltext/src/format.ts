import { LineError, scan, type Token } from "./compiler/lexer";

// The one way a recipe file is laid out: two spaces a level, one space
// between words, a blank line between recipes. Only spaces and blank lines
// change, never what a line says, so it reads messages as it did before.

type Line = {
  width: number;
  text: string;
  // Empty on a line that's only a comment.
  tokens: Token[];
  blankBefore: boolean;
};

// Words before a "(" that groups, rather than calls.
const NOT_CALLED = new Set(["and", "or", "not", "if", "in", "contains"]);
const TOP_LEVEL = new Set(["language", "defaults", "define", "recipe"]);

const isSymbol = (token: Token | undefined, ...texts: string[]) =>
  token?.kind === "symbol" && texts.includes(token.text);

// Whether a "-" here makes a number negative, instead of taking away.
function isUnary(before: Token | undefined): boolean {
  if (!before) return true;
  if (before.kind === "symbol") return !isSymbol(before, ")", "]");
  return before.kind === "word" && NOT_CALLED.has(before.text);
}

function spaced(tokens: Token[], at: number): boolean {
  const [before, left, right] = [tokens[at - 2], tokens[at - 1], tokens[at]];
  if (isSymbol(left, "(", "[", ".", "..", "~")) return false;
  if (isSymbol(right, ")", "]", ",", ".", "..")) return false;
  if (isSymbol(left, "-") && isUnary(before)) return false;
  if (isSymbol(right, "(") && left.kind === "word") {
    return NOT_CALLED.has(left.text);
  }
  return true;
}

function sameTokens(a: Token[], b: Token[]): boolean {
  const plain = (tokens: Token[]) =>
    JSON.stringify(tokens.map((token) => ({ ...token, col: 0 })));
  return plain(a) === plain(b);
}

function lineText(text: string): Pick<Line, "text" | "tokens"> {
  const { tokens, ends, comment } = scan(text);
  // An id is joined by hyphens (SPEC.md section 7), so `bank-2` isn't a
  // subtraction there.
  const ids =
    tokens[0]?.kind === "word" &&
    tokens[0].text === "stacks" &&
    tokens[1]?.kind === "word" &&
    tokens[1].text === "on";
  const said = tokens.map((token, i) => text.slice(token.col - 1, ends[i]));
  const join = (space: (i: number) => boolean) =>
    said.map((part, i) => (i > 0 && space(i) ? ` ${part}` : part)).join("");
  let out = join((i) =>
    ids ? tokens[i].col - 1 > ends[i - 1] : spaced(tokens, i),
  );
  // Closed up, `3 . 12` would be a number: only in a line that's wrong
  // anyway, but it should stay the same mistake.
  if (!sameTokens(scan(out).tokens, tokens)) out = join(() => true);
  if (comment !== null) {
    const note = text.slice(comment + 1).trimEnd();
    out += `${out ? "  " : ""}#${note && !/^[\s#!]/.test(note) ? " " : ""}${note}`;
  }
  return { text: out, tokens };
}

function readLines(source: string): Line[] {
  const lines: Line[] = [];
  let blankBefore = false;
  const texts = source.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  for (const [index, raw] of texts.entries()) {
    if (raw.trim() === "") {
      blankBefore = true;
      continue;
    }
    const indent = /^[ \t]*/.exec(raw)![0].replace(/\t/g, "  ");
    let read: ReturnType<typeof lineText>;
    try {
      read = lineText(raw);
    } catch (error) {
      if (!(error instanceof LineError)) throw error;
      throw new SyntaxError(`${error.message} (${index + 1}:${error.column})`, {
        cause: error,
      });
    }
    lines.push({ width: indent.length, ...read, blankBefore });
    blankBefore = false;
  }
  return lines;
}

// How deep each line is. Any deeper indent opens one level, so a file
// indented by tabs or four spaces comes out right.
function levels(lines: Line[]): number[] {
  const open = [0];
  const out: number[] = [];
  let comments: number[] = [];
  const place = (next: number, widths: number[]) => {
    // A comment stays in the block it's lined up with, but never shallower
    // than the line after it.
    for (const index of comments) {
      const fits = widths.filter((w) => w <= lines[index].width).length - 1;
      out[index] = Math.max(next, fits);
    }
    comments = [];
  };
  lines.forEach((line, index) => {
    if (line.tokens.length === 0) {
      comments.push(index);
      return;
    }
    const before = [...open];
    while (open.length > 1 && open[open.length - 1] > line.width) open.pop();
    if (line.width > open[open.length - 1]) open.push(line.width);
    out[index] = open.length - 1;
    place(out[index], before);
  });
  place(0, open);
  return out;
}

// Throws a SyntaxError for a line that can't be read, such as one with an
// unterminated string.
export function format(source: string): string {
  const lines = readLines(source);
  const depth = levels(lines);
  const out: string[] = [];
  // Whether the line opens a block of the file, itself or as the comment
  // above one.
  const opens = lines.map(() => false);
  for (let i = lines.length - 1; i >= 0; i--) {
    const [head] = lines[i].tokens;
    opens[i] = head
      ? depth[i] === 0 && head.kind === "word" && TOP_LEVEL.has(head.text)
      : depth[i] === 0 && !!opens[i + 1] && !lines[i + 1].blankBefore;
  }
  lines.forEach((line, i) => {
    if (i > 0) {
      const attached =
        opens[i - 1] && lines[i - 1].tokens.length === 0 && !line.blankBefore;
      const firstInBlock =
        depth[i] > depth[i - 1] && lines[i - 1].tokens.length > 0;
      const [head] = line.tokens;
      const branch = head?.kind === "word" && head.text === "or";
      if (
        (opens[i] && !attached) ||
        (line.blankBefore && !firstInBlock && !branch)
      ) {
        out.push("");
      }
    }
    out.push("  ".repeat(depth[i]) + line.text);
  });
  return out.length ? `${out.join("\n")}\n` : "";
}
