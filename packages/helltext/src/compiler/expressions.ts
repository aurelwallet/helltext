import {
  FUNCTIONS,
  type CompareOp,
  type Expr,
  type FunctionName,
  type Literal,
} from "../compiled";
import { LIMITS } from "../limits";
import { Cursor, describe, isName } from "./cursor";
import { LineError } from "./lexer";
import { CLOCKS, DATE_ORDERS, isCurrencyCode, isZone } from "./values";

// SPEC.md section 13, with the grammar in section 8.

const COMPARE: CompareOp[] = ["=", "!=", "<=", ">=", "<", ">"];

const TOO_DEEP = `expressions nest at most ${LIMITS.expressionDepth} levels deep`;

// Reads a part that nests one level further in.
function nested<T>(c: Cursor, read: () => T): T {
  if (c.nesting >= LIMITS.expressionDepth) c.fail(TOO_DEEP);
  c.nesting++;
  try {
    return read();
  } finally {
    c.nesting--;
  }
}

function children(e: Expr): Expr[] {
  if ("args" in e) return e.args;
  if ("left" in e) return [e.left, e.right];
  if ("arg" in e) return [e.arg];
  return [];
}

// Whether the tree is deeper than a compiled file may hold (section 17).
function tooDeep(e: Expr, depth = 1): boolean {
  if (depth > LIMITS.expressionDepth) return true;
  return children(e).some((child) => tooDeep(child, depth + 1));
}

function isFunction(name: string): name is FunctionName {
  return Object.hasOwn(FUNCTIONS, name);
}

function literal(c: Cursor): Literal | undefined {
  const token = c.peek();
  if (token?.kind === "string") {
    c.next("a value");
    return token.value;
  }
  if (token?.kind === "number") {
    c.next("a value");
    return token.value;
  }
  for (const [word, value] of [
    ["true", true],
    ["false", false],
    ["none", null],
  ] as const) {
    if (c.word(word)) return value;
  }
  return undefined;
}

// Literal arguments that can be checked now.
function checkArgs(name: FunctionName, args: Expr[], cols: number[]): void {
  const text = (index: number) => {
    const arg = args[index];
    return arg && "value" in arg && typeof arg.value === "string"
      ? arg.value
      : null;
  };
  const check = (
    index: number,
    ok: (value: string) => boolean,
    what: string,
  ) => {
    const value = text(index);
    if (value !== null && !ok(value)) {
      throw new LineError(cols[index], `"${value}" isn't ${what}`);
    }
  };
  if (name === "datetime") {
    check(
      2,
      isZone,
      'a time zone: use an offset like "+03:00" or a name like "Europe/Berlin"',
    );
  }
  if (name === "money" || name === "asMoney") {
    check(
      1,
      isCurrencyCode,
      'a currency code: use three capital letters, like "USD"',
    );
  }
  if (name === "asDate") {
    check(
      1,
      (v) => (DATE_ORDERS as readonly string[]).includes(v),
      `a date order: use ${DATE_ORDERS.join(" or ")}`,
    );
  }
  if (name === "asTime") {
    check(
      1,
      (v) => (CLOCKS as readonly string[]).includes(v),
      `a clock: use ${CLOCKS.join(", ")}`,
    );
  }
}

function call(c: Cursor, name: string, col: number): Expr {
  if (!isFunction(name)) {
    throw new LineError(col, `unknown function "${name}"`);
  }
  c.expectSymbol("(");
  const args: Expr[] = [];
  const cols: number[] = [];
  if (!c.isSymbol(")")) {
    do {
      cols.push(c.column());
      args.push(nested(c, () => anyExpression(c)));
    } while (c.symbol(","));
  }
  c.expectSymbol(")");
  const [min, max] = FUNCTIONS[name];
  if (args.length < min || args.length > max) {
    const wanted =
      max === 0
        ? "no"
        : min === max
          ? `${min}`
          : max === Infinity
            ? `${min} or more`
            : `${min} or ${max}`;
    throw new LineError(
      col,
      `${name} takes ${wanted} argument${wanted === "1" ? "" : "s"}, not ${args.length}`,
    );
  }
  checkArgs(name, args, cols);
  return { call: name, args };
}

function atom(c: Cursor): Expr {
  const value = literal(c);
  if (value !== undefined) return { value };
  if (c.symbol("(")) {
    const inner = nested(c, () => anyExpression(c));
    c.expectSymbol(")");
    return inner;
  }
  const token = c.peek();
  if (token?.kind === "word" && c.isSymbol("(", 1)) {
    c.next("a function");
    return call(c, token.text, token.col);
  }
  if (token?.kind === "word" && isName(token.text)) {
    c.next("a variable");
    c.reads.push({ name: token.text, column: token.col });
    return { var: token.text };
  }
  if (token?.kind === "word" && token.text.includes("-")) {
    c.fail(`"${token.text}" isn't a name: put spaces around "-" to subtract`);
  }
  c.fail(`expected a value, found ${describe(token)}`);
}

function unary(c: Cursor): Expr {
  if (!c.symbol("-")) return atom(c);
  const arg = nested(c, () => unary(c));
  if ("value" in arg && typeof arg.value === "number") {
    return { value: -arg.value };
  }
  return { op: "neg", arg };
}

function term(c: Cursor): Expr {
  let left = unary(c);
  while (c.symbol("*")) left = { op: "*", left, right: unary(c) };
  return left;
}

function sum(c: Cursor): Expr {
  let left = term(c);
  for (;;) {
    if (c.symbol("+")) left = { op: "+", left, right: term(c) };
    else if (c.symbol("-")) left = { op: "-", left, right: term(c) };
    else return left;
  }
}

function compare(c: Cursor): Expr {
  const left = sum(c);
  const op = COMPARE.find((symbol) => c.isSymbol(symbol));
  if (op) {
    c.symbol(op);
    return { op, left, right: sum(c) };
  }
  if (c.peek()?.kind === "number" && c.isSymbol("..", 1)) {
    const min = c.number("a number").value;
    c.symbol("..");
    const max = c.number("the end of the range");
    if (min > max.value)
      c.fail(`the range ${min}..${max.value} is backwards`, max);
    return { op: "range", arg: left, min, max: max.value };
  }
  if (c.word("in")) {
    c.expectSymbol("[");
    const values: Literal[] = [];
    do {
      const value = literal(c);
      if (value === undefined) {
        c.fail(
          `expected a string, number, true, false or none, found ${describe(c.peek())}`,
        );
      }
      values.push(value);
    } while (c.symbol(","));
    c.expectSymbol("]");
    return { op: "in", arg: left, values };
  }
  return left;
}

function not(c: Cursor): Expr {
  return c.word("not") ? { op: "not", arg: compare(c) } : compare(c);
}

function and(c: Cursor): Expr {
  let left = not(c);
  while (c.word("and")) left = { op: "and", left, right: not(c) };
  return left;
}

function anyExpression(c: Cursor): Expr {
  let left = and(c);
  while (c.word("or")) left = { op: "or", left, right: and(c) };
  return left;
}

export function expression(c: Cursor): Expr {
  const column = c.column();
  const e = anyExpression(c);
  if (tooDeep(e)) throw new LineError(column, TOO_DEEP);
  return e;
}
