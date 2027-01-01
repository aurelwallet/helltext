import { LineError, type Token } from "./lexer";

// SPEC.md section 7.
export const RESERVED = new Set([
  "language",
  "defaults",
  "define",
  "recipe",
  "when",
  "status",
  "use",
  "expect",
  "find",
  "capture",
  "skip",
  "optional",
  "either",
  "or",
  "check",
  "let",
  "output",
  "text",
  "until",
  "within",
  "words",
  "and",
  "not",
  "if",
  "in",
  "contains",
  "starts",
  "with",
  "matches",
  "none",
  "true",
  "false",
  "message",
  "end",
]);

const NAME = /^[a-z][A-Za-z0-9_]*$/;

export function isName(text: string): boolean {
  return NAME.test(text) && !RESERVED.has(text);
}

export function describe(token: Token | undefined): string {
  if (!token) return "the end of the line";
  switch (token.kind) {
    case "word":
    case "symbol":
      return `"${token.text}"`;
    case "number":
      return token.text;
    case "string":
      return `the string "${token.value}"`;
    case "pattern":
      return `the pattern /${token.source}/${token.flags}`;
  }
}

export class Cursor {
  private at = 0;
  // The variables read by expressions on this line.
  readonly reads: { name: string; column: number }[] = [];
  // How deep the expression being read nests, so far.
  nesting = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly lineEnd: number,
  ) {}

  peek(offset = 0): Token | undefined {
    return this.tokens[this.at + offset];
  }

  done(): boolean {
    return this.at >= this.tokens.length;
  }

  column(): number {
    return this.peek()?.col ?? this.lineEnd;
  }

  fail(message: string, token = this.peek()): never {
    throw new LineError(token?.col ?? this.lineEnd, message);
  }

  next(what: string): Token {
    const token = this.peek();
    if (!token) this.fail(`expected ${what}, found the end of the line`);
    this.at++;
    return token;
  }

  isWord(text: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token?.kind === "word" && token.text === text;
  }

  isSymbol(text: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token?.kind === "symbol" && token.text === text;
  }

  word(text: string): boolean {
    if (!this.isWord(text)) return false;
    this.at++;
    return true;
  }

  symbol(text: string): boolean {
    if (!this.isSymbol(text)) return false;
    this.at++;
    return true;
  }

  expectWord(text: string): void {
    if (!this.word(text)) {
      this.fail(`expected "${text}", found ${describe(this.peek())}`);
    }
  }

  expectSymbol(text: string): void {
    if (!this.symbol(text)) {
      this.fail(`expected "${text}", found ${describe(this.peek())}`);
    }
  }

  name(what: string): string {
    const token = this.peek();
    if (token?.kind !== "word" || !isName(token.text)) {
      if (token?.kind === "word" && RESERVED.has(token.text)) {
        this.fail(`"${token.text}" is reserved and can't be ${what}`);
      }
      this.fail(`expected ${what}, found ${describe(token)}`);
    }
    this.at++;
    return token.text;
  }

  number(what: string): Extract<Token, { kind: "number" }> {
    const token = this.peek();
    if (token?.kind !== "number") {
      this.fail(`expected ${what}, found ${describe(token)}`);
    }
    this.at++;
    return token;
  }

  count(what: string): number {
    const token = this.number(what);
    if (!Number.isInteger(token.value) || token.value < 1) {
      this.fail(`${what} must be a whole number of at least 1`, token);
    }
    return token.value;
  }

  string(what: string): Extract<Token, { kind: "string" }> {
    const token = this.peek();
    if (token?.kind !== "string") {
      this.fail(`expected ${what}, found ${describe(token)}`);
    }
    this.at++;
    return token;
  }

  end(): void {
    if (!this.done()) this.fail(`unexpected ${describe(this.peek())}`);
  }
}
