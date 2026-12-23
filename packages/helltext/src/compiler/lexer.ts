// SPEC.md section 7: one line of a recipe file into tokens.

export type Token =
  | { kind: "word"; text: string; col: number }
  | { kind: "number"; text: string; value: number; col: number }
  | { kind: "string"; value: string; col: number }
  | { kind: "pattern"; source: string; flags: string; col: number }
  | { kind: "symbol"; text: string; col: number };

// A problem at a column of the current line (1-based).
export class LineError extends Error {
  constructor(
    readonly column: number,
    message: string,
  ) {
    super(message);
  }
}

const SYMBOLS = [
  "..",
  ".",
  "!=",
  "<=",
  ">=",
  "=",
  "<",
  ">",
  "+",
  "-",
  "*",
  "(",
  ")",
  "[",
  "]",
  ",",
  "|",
  "~",
];

// A word may hold a hyphen only between letters and digits, as in
// `day-first`, so `cost-1` is still a subtraction.
const WORD = /[A-Za-z0-9_]+(?:-[A-Za-z][A-Za-z0-9_]*)*/y;
const NUMBER = /\d+(?:\.\d+)?/y;
const SPACE = /[ \t]+/y;

function stick(re: RegExp, text: string, at: number): string | null {
  re.lastIndex = at;
  return re.exec(text)?.[0] ?? null;
}

function readString(text: string, start: number): [string, number] {
  let value = "";
  let at = start + 1;
  while (at < text.length) {
    const char = text[at];
    if (char === '"') return [value, at + 1];
    if (char === "\\") {
      const next = text[at + 1];
      if (next !== '"' && next !== "\\") {
        throw new LineError(
          at + 1,
          next === undefined
            ? "unterminated string"
            : `unknown escape "\\${next}" in a string: only \\" and \\\\ are allowed`,
        );
      }
      value += next;
      at += 2;
      continue;
    }
    value += char;
    at++;
  }
  throw new LineError(start + 1, "unterminated string");
}

function readPattern(
  text: string,
  start: number,
): [{ source: string; flags: string }, number] {
  let at = start + 1;
  let inClass = false;
  while (at < text.length) {
    const char = text[at];
    if (char === "\\") {
      at += 2;
      continue;
    }
    if (char === "[") inClass = true;
    else if (char === "]") inClass = false;
    else if (char === "/" && !inClass) break;
    at++;
  }
  if (at >= text.length) throw new LineError(start + 1, "unterminated pattern");
  const source = text.slice(start + 1, at);
  if (source === "") throw new LineError(start + 1, "empty pattern");
  const flags = stick(/[A-Za-z]*/y, text, at + 1)!;
  for (const [index, flag] of [...flags].entries()) {
    if (!"isu".includes(flag)) {
      throw new LineError(
        at + 2 + index,
        `unknown pattern flag "${flag}": use i, s or u`,
      );
    }
    if (flags.indexOf(flag) !== index) {
      throw new LineError(at + 2 + index, `pattern flag "${flag}" is repeated`);
    }
  }
  return [{ source, flags }, at + 1 + flags.length];
}

export function lex(text: string): Token[] {
  return scan(text).tokens;
}

// With where each token ends and where the comment starts (both 0-based),
// for the formatter.
export function scan(text: string): {
  tokens: Token[];
  ends: number[];
  comment: number | null;
} {
  const tokens: Token[] = [];
  const ends: number[] = [];
  let comment: number | null = null;
  let at = 0;
  while (at < text.length) {
    const space = stick(SPACE, text, at);
    if (space) {
      at += space.length;
      continue;
    }
    const col = at + 1;
    const char = text[at];
    if (char === "#") {
      comment = at;
      break;
    }
    if (char === '"') {
      const [value, end] = readString(text, at);
      tokens.push({ kind: "string", value, col });
      at = end;
      ends.push(at);
      continue;
    }
    if (char === "/") {
      const [pattern, end] = readPattern(text, at);
      tokens.push({ kind: "pattern", ...pattern, col });
      at = end;
      ends.push(at);
      continue;
    }
    const word = stick(WORD, text, at);
    if (word) {
      const number = stick(NUMBER, text, at);
      if (number && number.length >= word.length) {
        tokens.push({
          kind: "number",
          text: number,
          value: Number(number),
          col,
        });
        at += number.length;
      } else {
        tokens.push({ kind: "word", text: word, col });
        at += word.length;
      }
      ends.push(at);
      continue;
    }
    const symbol = SYMBOLS.find((s) => text.startsWith(s, at));
    if (!symbol) {
      const shown = String.fromCodePoint(text.codePointAt(at)!);
      throw new LineError(col, `unexpected character "${shown}"`);
    }
    tokens.push({ kind: "symbol", text: symbol, col });
    at += symbol.length;
    ends.push(at);
  }
  return { tokens, ends, comment };
}
