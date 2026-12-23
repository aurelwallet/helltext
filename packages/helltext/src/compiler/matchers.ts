import type {
  CodeOptions,
  DateOptions,
  Matcher,
  MoneyOptions,
  NumberOptions,
  Pattern,
  PhoneOptions,
  TimeOptions,
} from "../compiled";
import { normalise, words } from "../message";
import { parseNumberFormat } from "../number-format";
import { Cursor, describe } from "./cursor";
import { LineError, type Token } from "./lexer";
import { checkPattern } from "./pattern";
import { CLOCKS, DATE_ORDERS, isCurrencyCode } from "./values";

// SPEC.md section 12: matchers and their options.

type Arg =
  | { kind: "word"; text: string; col: number }
  | { kind: "number"; value: number; col: number }
  | { kind: "string"; value: string; col: number }
  | { kind: "range"; min: number; max: number; col: number };

type Option = { name: string; args: Arg[]; col: number };

const OPTION_NAMES: Record<string, string[]> = {
  code: ["length", "caps", "letters", "digits", "mixed", "ascii"],
  number: ["format", "integer", "signed", "min", "max"],
  money: ["currency", "mark", "marks", "format", "signed", "negative"],
  date: ["order", "year"],
  time: ["12h", "24h", "either", "compact", "zone"],
  phone: ["country", "digits"],
};

export const MATCHER_NAMES = [...Object.keys(OPTION_NAMES), "word", "words"];

// Every matcher and its options, for editors.
export const MATCHERS: Readonly<Record<string, readonly string[]>> = {
  ...OPTION_NAMES,
  word: [],
  words: [],
};

function fail(col: number, message: string): never {
  throw new LineError(col, message);
}

export function pattern(token: Extract<Token, { kind: "pattern" }>): Pattern {
  const check = checkPattern(token.source, token.flags);
  if (!check.ok) fail(token.col, check.message);
  return { source: token.source, flags: token.flags };
}

function readOptions(c: Cursor): Option[] {
  const options: Option[] = [];
  if (c.isSymbol(")")) c.fail("empty options: leave out the brackets");
  do {
    const head = c.next("an option");
    if (head.kind !== "word") {
      c.fail(`expected an option, found ${describe(head)}`, head);
    }
    const option: Option = { name: head.text, args: [], col: head.col };
    while (!c.done() && !c.isSymbol(",") && !c.isSymbol(")")) {
      const token = c.next("an option value");
      if (token.kind === "word") {
        option.args.push({ kind: "word", text: token.text, col: token.col });
      } else if (token.kind === "string") {
        option.args.push({
          kind: "string",
          value: token.value,
          col: token.col,
        });
      } else if (token.kind === "number" && c.symbol("..")) {
        const max = c.number("the end of the range");
        option.args.push({
          kind: "range",
          min: token.value,
          max: max.value,
          col: token.col,
        });
      } else if (token.kind === "number") {
        option.args.push({
          kind: "number",
          value: token.value,
          col: token.col,
        });
      } else {
        c.fail(`unexpected ${describe(token)} in an option`, token);
      }
    }
    options.push(option);
  } while (c.symbol(","));
  c.expectSymbol(")");
  return options;
}

const WHOLE = /^\d+$/;

function bounds(option: Option, what: string): [number, number] {
  const [arg] = option.args;
  if (
    option.args.length !== 1 ||
    (arg.kind !== "number" && arg.kind !== "range")
  ) {
    fail(
      option.col,
      `${option.name} needs a number or a range: ${option.name} 10, ${option.name} 8..12`,
    );
  }
  const [min, max] =
    arg.kind === "number" ? [arg.value, arg.value] : [arg.min, arg.max];
  if (!WHOLE.test(String(min)) || !WHOLE.test(String(max)) || min < 1) {
    fail(arg.col, `${what} must be whole numbers of at least 1`);
  }
  if (min > max) fail(arg.col, `the range ${min}..${max} is backwards`);
  return [min, max];
}

function noArgs(option: Option): true {
  if (option.args.length > 0) {
    fail(option.args[0].col, `${option.name} takes no value`);
  }
  return true;
}

function oneString(option: Option, example: string): string {
  const [arg] = option.args;
  if (option.args.length !== 1 || arg.kind !== "string") {
    fail(
      option.col,
      `${option.name} needs one string: ${option.name} ${example}`,
    );
  }
  return arg.value;
}

function strings(option: Option, example: string): string[] {
  if (
    option.args.length === 0 ||
    option.args.some((arg) => arg.kind !== "string" || arg.value === "")
  ) {
    fail(
      option.col,
      `${option.name} needs one or more strings: ${option.name} ${example}`,
    );
  }
  return option.args.map((arg) => (arg as { value: string }).value);
}

function oneNumber(option: Option): number {
  const [arg] = option.args;
  if (option.args.length !== 1 || arg.kind !== "number") {
    fail(option.col, `${option.name} needs a number: ${option.name} 100`);
  }
  return arg.value;
}

function oneWord<T extends string>(option: Option, allowed: readonly T[]): T {
  const [arg] = option.args;
  const list = allowed.join(" or ");
  if (option.args.length !== 1 || arg.kind !== "word") {
    fail(option.col, `${option.name} needs ${list}`);
  }
  if (!allowed.includes(arg.text as T)) {
    fail(arg.col, `${option.name} must be ${list}, not "${arg.text}"`);
  }
  return arg.text as T;
}

export function currencyCode(value: string, col: number): string {
  if (!isCurrencyCode(value)) {
    fail(
      col,
      `"${value}" isn't a currency code: use three capital letters, like "USD"`,
    );
  }
  return value;
}

export function numberFormat(value: string, col: number): string {
  if (!parseNumberFormat(value)) {
    fail(
      col,
      `"${value}" isn't a number format: write 1234.56 the way messages do, like "1,234.56", "1.234,56" or "1,23,456.78"`,
    );
  }
  return value;
}

function conflict(seen: Map<string, Option>, groups: string[][]): void {
  for (const group of groups) {
    const present = group.filter((name) => seen.has(name));
    if (present.length > 1) {
      const later = seen.get(present[1])!;
      fail(later.col, `${present[0]} and ${present[1]} can't be used together`);
    }
  }
}

function build(matcher: string, options: Option[]): Matcher {
  const seen = new Map<string, Option>();
  for (const option of options) {
    if (!OPTION_NAMES[matcher].includes(option.name)) {
      fail(
        option.col,
        `unknown option "${option.name}" for ${matcher}: use ${OPTION_NAMES[matcher].join(", ")}`,
      );
    }
    if (seen.has(option.name)) {
      fail(option.col, `the option ${option.name} is given twice`);
    }
    seen.set(option.name, option);
  }
  const get = (name: string) => seen.get(name);

  switch (matcher) {
    case "code": {
      conflict(seen, [["letters", "digits", "mixed"]]);
      const out: CodeOptions = {};
      const length = get("length");
      if (length) out.length = bounds(length, "lengths");
      for (const flag of [
        "caps",
        "letters",
        "digits",
        "mixed",
        "ascii",
      ] as const) {
        const option = get(flag);
        if (option) out[flag] = noArgs(option);
      }
      return { code: out };
    }
    case "number":
    case "money": {
      const out: NumberOptions & MoneyOptions = {};
      const format = get("format");
      if (format) {
        out.format = numberFormat(
          oneString(format, '"1.234,56"'),
          format.args[0].col,
        );
      }
      const signed = get("signed");
      if (signed) out.signed = noArgs(signed);
      if (matcher === "number") {
        const integer = get("integer");
        if (integer) out.integer = noArgs(integer);
        const min = get("min");
        const max = get("max");
        if (min) out.min = oneNumber(min);
        if (max) out.max = oneNumber(max);
        if (
          out.min !== undefined &&
          out.max !== undefined &&
          out.min > out.max
        ) {
          fail(max!.col, `max ${out.max} is less than min ${out.min}`);
        }
        return { number: out as NumberOptions };
      }
      conflict(seen, [["mark", "marks"]]);
      const currency = get("currency");
      if (currency) {
        out.currency = currencyCode(
          oneString(currency, '"USD"'),
          currency.args[0].col,
        );
      }
      const mark = get("mark");
      if (mark) out.mark = oneWord(mark, ["required", "none"] as const);
      const marks = get("marks");
      if (marks) out.marks = strings(marks, '"$" "US$"');
      const negative = get("negative");
      if (negative) out.negative = strings(negative, '"DR"');
      return { money: out as MoneyOptions };
    }
    case "date": {
      const out: DateOptions = {};
      const order = get("order");
      if (order) out.order = oneWord(order, DATE_ORDERS);
      const year = get("year");
      if (year) {
        oneWord(year, ["optional"] as const);
        out.yearOptional = true;
      }
      return { date: out };
    }
    case "time": {
      conflict(seen, [["12h", "24h", "either"]]);
      const out: TimeOptions = {};
      for (const clock of CLOCKS) {
        const option = get(clock);
        if (option && noArgs(option)) out.clock = clock;
      }
      const compact = get("compact");
      if (compact) {
        noArgs(compact);
        if (out.clock !== "24h") fail(compact.col, "compact needs 24h");
        out.compact = true;
      }
      const zone = get("zone");
      if (zone) out.zone = noArgs(zone);
      return { time: out };
    }
    default: {
      const out: PhoneOptions = {};
      const country = get("country");
      if (country) {
        const [code, trunkWord, trunk] = country.args;
        if (
          country.args.length !== 3 ||
          code.kind !== "string" ||
          trunkWord.kind !== "word" ||
          trunkWord.text !== "trunk" ||
          trunk.kind !== "string"
        ) {
          fail(
            country.col,
            'country needs a code and a trunk prefix: country "44" trunk "0"',
          );
        }
        out.national = phones(code.value, code.col, trunk.value, trunk.col);
      }
      const digits = get("digits");
      if (digits) out.digits = bounds(digits, "digit counts");
      return { phone: out };
    }
  }
}

export function phones(
  country: string,
  countryCol: number,
  trunk: string,
  trunkCol: number,
): { country: string; trunk: string } {
  if (!/^[1-9]\d{0,2}$/.test(country)) {
    fail(
      countryCol,
      `"${country}" isn't a country calling code: 1 to 3 digits, like "44"`,
    );
  }
  if (!/^\d{1,2}$/.test(trunk)) {
    fail(trunkCol, `"${trunk}" isn't a trunk prefix: 1 or 2 digits, like "0"`);
  }
  return { country, trunk };
}

function wordCount(c: Cursor): Matcher {
  c.expectSymbol("(");
  const min = c.number("a number of words");
  const max = c.symbol("..") ? c.number("the end of the range") : min;
  for (const token of [min, max]) {
    if (!Number.isInteger(token.value) || token.value < 1) {
      c.fail("word counts must be whole numbers of at least 1", token);
    }
  }
  if (min.value > max.value) {
    c.fail(`the range ${min.value}..${max.value} is backwards`, min);
  }
  c.expectSymbol(")");
  return { word: { min: min.value, max: max.value } };
}

export function matcher(c: Cursor): Matcher {
  const token = c.next("a matcher");
  if (token.kind === "symbol" && token.text === "~") {
    const text = c.peek();
    if (text?.kind !== "string") {
      c.fail(`~ goes before words in quotes, found ${describe(text)}`);
    }
    return { ...wordsOf(c.string("words in quotes")), fuzzy: true };
  }
  if (token.kind === "string") return wordsOf(token);
  if (token.kind === "pattern") return { pattern: pattern(token) };
  if (token.kind === "word") {
    if (token.text === "end") return { end: true };
    if (token.text === "word") {
      if (c.isSymbol("("))
        c.fail("word takes no options: use words(N) for more");
      return { word: { min: 1, max: 1 } };
    }
    if (token.text === "words") return wordCount(c);
    if (token.text in OPTION_NAMES) {
      return build(token.text, c.symbol("(") ? readOptions(c) : []);
    }
  }
  c.fail(
    `expected a matcher (words in quotes, a pattern, end, or ${MATCHER_NAMES.join(", ")}), found ${describe(token)}`,
    token,
  );
}

function wordsOf(token: Extract<Token, { kind: "string" }>): {
  words: string[];
} {
  const found = words(normalise(token.value)).map((word) => word.text);
  if (found.length === 0) fail(token.col, "these quotes hold no words");
  return { words: found };
}

export function alternatives(c: Cursor): Matcher[] {
  const list = [matcher(c)];
  while (c.symbol("|")) list.push(matcher(c));
  return list;
}
