// The compiled form of a recipe file (SPEC.md section 18).

export type Pattern = { source: string; flags: string };

export type DateOrder = "day-first" | "month-first";
export type Clock = "12h" | "24h" | "either";
export type NationalPhones = { country: string; trunk: string };

export type CodeOptions = {
  length?: [number, number];
  caps?: true;
  letters?: true;
  digits?: true;
  mixed?: true;
  ascii?: true;
};

export type NumberOptions = {
  format?: string;
  integer?: true;
  signed?: true;
  min?: number;
  max?: number;
};

export type MoneyOptions = {
  currency?: string;
  mark?: "required" | "none";
  marks?: string[];
  format?: string;
  signed?: true;
  negative?: string[];
};

export type DateOptions = { order?: DateOrder; yearOptional?: true };

export type TimeOptions = { clock?: Clock; compact?: true; zone?: true };

export type PhoneOptions = {
  national?: NationalPhones;
  digits?: [number, number];
};

export type Matcher =
  | { words: string[]; fuzzy?: true }
  | { code: CodeOptions }
  | { number: NumberOptions }
  | { money: MoneyOptions }
  | { date: DateOptions }
  | { time: TimeOptions }
  | { phone: PhoneOptions }
  | { word: { min: number; max: number } }
  | { pattern: Pattern }
  | { end: true };

export const FUNCTIONS = {
  words: [1, 1],
  letters: [1, 1],
  digits: [1, 1],
  length: [1, 1],
  caps: [1, 1],
  upper: [1, 1],
  lower: [1, 1],
  trim: [1, 1],
  name: [1, 1],
  replace: [3, 3],
  datetime: [2, 3],
  time: [1, 1],
  money: [1, 2],
  asMoney: [1, 2],
  asNumber: [1, 1],
  asDate: [1, 2],
  asTime: [1, 2],
  asPhone: [1, 1],
  received: [0, 0],
  coalesce: [2, Infinity],
} as const satisfies Record<string, readonly [number, number]>;

export type FunctionName = keyof typeof FUNCTIONS;

export type Literal = string | number | boolean | null;

export type CompareOp = "=" | "!=" | "<" | "<=" | ">" | ">=";
export type BinaryOp = "+" | "-" | "*" | "and" | "or" | CompareOp;

export type Expr =
  | { value: Literal }
  | { var: string }
  | { call: FunctionName; args: Expr[] }
  | { op: BinaryOp; left: Expr; right: Expr }
  | { op: "neg" | "not"; arg: Expr }
  | { op: "range"; arg: Expr; min: number; max: number }
  | { op: "in"; arg: Expr; values: Literal[] };

export type Test = { not?: true } & (
  { contains: Matcher[] } | { startsWith: Matcher[] } | { matches: Pattern }
);

export type Step = { line: number } & (
  | { op: "expect"; match: Matcher[] }
  | { op: "find"; match: Matcher[]; within?: number }
  | { op: "capture"; name: string; match: Matcher[] }
  | { op: "capture"; name: string; until: Matcher[] }
  | { op: "capture"; pattern: Pattern; groups: string[] }
  | { op: "skip"; match: Matcher[] }
  | { op: "skip"; words: number }
  | { op: "check"; expr: Expr }
  | { op: "let"; name: string; expr: Expr }
  | { op: "use"; name: string }
  | { op: "optional"; steps: Step[] }
  | { op: "either"; branches: Step[][] }
);

export type Field = { line: number } & (
  { value: Expr; if?: Expr } | { message: { until?: Matcher[] } }
);

export type StackLine = {
  field: string;
  op: "equals" | "contains";
  value: Expr;
};

export type StacksOn = {
  plugin: string;
  ability: string;
  match: StackLine[];
};

export type Recipe = {
  name: string;
  line: number;
  status: "supported" | "coming";
  when: Test[];
  steps: Step[];
  output: Record<string, Field>;
  // Language 2 (SPEC.md 14.2).
  stacksOn?: StacksOn;
};

export type Defaults = {
  currency?: string;
  timezone?: string;
  dates?: DateOrder;
  numbers?: string;
  months?: string[][];
  weekdays?: string[][];
  meridiem?: [string[], string[]];
  phones?: NationalPhones;
  pivot?: number;
};

export type CompiledFile = {
  language: number;
  defaults: Defaults;
  defines: Record<string, Step[]>;
  recipes: Recipe[];
};
