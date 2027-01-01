import type {
  CompiledFile,
  Expr,
  FunctionName,
  Matcher,
  Recipe,
  Step,
} from "../compiled";
import { compare, formatDecimal, fromNumber, type Decimal } from "../decimal";
import type { PreparedHost } from "../host";
import type { Value, ValueType } from "../value";

// SPEC.md section 15.

export type ContractField = {
  name: string;
  type: ValueType | "any";
  required?: boolean;
  values?: string[];
  min?: number;
  max?: number;
  positive?: boolean;
  maxLength?: number;
  cut?: boolean;
  // A currency code, or the same currency as another field.
  currency?: string | { sameAs: string };
};

export type Contract = ContractField[];

function major(host: PreparedHost, value: Value): Decimal | null {
  if (value.type === "number") return value.value;
  if (value.type === "money") {
    const scale = host.currencies.get(value.currency)?.decimals ?? 0;
    return { units: BigInt(value.minor), scale };
  }
  return null;
}

// A number or money, as shown in a reason.
function shown(value: Value, amount: Decimal): string {
  const text = formatDecimal(amount);
  return value.type === "money" ? `${text} ${value.currency}` : text;
}

// Checks an output, cutting text where the contract says to. The reason
// it fails, or null.
export function checkContract(
  output: Map<string, Value>,
  contract: Contract,
  host: PreparedHost,
): string | null {
  for (const field of contract) {
    const name = JSON.stringify(field.name);
    const value = output.get(field.name);
    if (!value) {
      if (field.required) return `missing required field ${name}`;
      continue;
    }
    if (field.type !== "any" && value.type !== field.type) {
      return `field ${name} must be ${field.type}, got ${value.type}`;
    }
    if (value.type === "text") {
      if (field.maxLength !== undefined) {
        const chars = [...value.text];
        if (chars.length > field.maxLength) {
          if (!field.cut) {
            return `field ${name} must be at most ${field.maxLength} characters, got ${chars.length}`;
          }
          output.set(field.name, {
            type: "text",
            text: chars.slice(0, field.maxLength).join(""),
          });
        }
      }
      const text = (output.get(field.name) as { text: string }).text;
      if (field.values && !field.values.includes(text)) {
        const allowed = field.values.map((v) => JSON.stringify(v)).join(", ");
        return `field ${name} must be one of ${allowed}, got ${JSON.stringify(text)}`;
      }
    }
    const amount = major(host, value);
    if (amount) {
      if (field.positive && compare(amount, fromNumber(0)) <= 0) {
        return `field ${name} must be more than 0, got ${shown(value, amount)}`;
      }
      if (
        field.min !== undefined &&
        compare(amount, fromNumber(field.min)) < 0
      ) {
        return `field ${name} must be at least ${field.min}, got ${shown(value, amount)}`;
      }
      if (
        field.max !== undefined &&
        compare(amount, fromNumber(field.max)) > 0
      ) {
        return `field ${name} must be at most ${field.max}, got ${shown(value, amount)}`;
      }
    }
    if (value.type === "money" && field.currency !== undefined) {
      if (typeof field.currency === "string") {
        if (value.currency !== field.currency) {
          return `field ${name} must be in ${field.currency}, got ${value.currency}`;
        }
      } else {
        const other = output.get(field.currency.sameAs);
        if (other?.type === "money" && other.currency !== value.currency) {
          return `field ${name} must be in the same currency as ${JSON.stringify(field.currency.sameAs)} (${other.currency}), got ${value.currency}`;
        }
      }
    }
  }
  return null;
}

// --- Checking ahead ---

type Types = Set<ValueType>;

const ALL: ValueType[] = [
  "text",
  "number",
  "money",
  "date",
  "time",
  "datetime",
  "phone",
  "boolean",
];

const RETURNS: Record<Exclude<FunctionName, "coalesce">, ValueType> = {
  words: "number",
  letters: "number",
  digits: "number",
  length: "number",
  caps: "boolean",
  upper: "text",
  lower: "text",
  trim: "text",
  name: "text",
  replace: "text",
  datetime: "datetime",
  time: "time",
  money: "money",
  asMoney: "money",
  asNumber: "number",
  asDate: "date",
  asTime: "time",
  asPhone: "phone",
  received: "datetime",
};

function matcherType(matcher: Matcher): ValueType {
  for (const type of ["number", "money", "date", "time", "phone"] as const) {
    if (type in matcher) return type;
  }
  return "text";
}

export function exprTypes(expr: Expr, vars: Map<string, Types>): Types {
  if ("value" in expr) {
    const value = expr.value;
    if (value === null) return new Set();
    return new Set([
      typeof value === "string"
        ? "text"
        : typeof value === "number"
          ? "number"
          : "boolean",
    ]);
  }
  if ("var" in expr) return vars.get(expr.var) ?? new Set(ALL);
  if ("call" in expr) {
    if (expr.call === "coalesce") {
      return new Set(expr.args.flatMap((arg) => [...exprTypes(arg, vars)]));
    }
    return new Set([RETURNS[expr.call]]);
  }
  switch (expr.op) {
    case "+":
    case "-":
    case "*": {
      // What each pair of operand types gives (SPEC.md 13.2).
      const left = exprTypes(expr.left, vars);
      const right = exprTypes(expr.right, vars);
      const types: Types = new Set();
      if (left.has("number") && right.has("number")) types.add("number");
      const moneyAndNumber =
        (left.has("money") && right.has("number")) ||
        (left.has("number") && right.has("money"));
      const twoMoney =
        expr.op !== "*" && left.has("money") && right.has("money");
      if (moneyAndNumber || twoMoney) types.add("money");
      if (expr.op === "+" && left.has("text") && right.has("text"))
        types.add("text");
      return types;
    }
    case "neg": {
      const types = exprTypes(expr.arg, vars);
      return new Set([...types].filter((t) => t === "number" || t === "money"));
    }
    default:
      return new Set(["boolean"]);
  }
}

function stateKey(name: string, vars: Map<string, Types>): string {
  const entries = [...vars].map(([v, types]) => `${v}:${[...types].sort()}`);
  return `${name}\n${entries.sort().join("\n")}`;
}

function copyTypes(from: Map<string, Types>, to: Map<string, Types>): void {
  to.clear();
  for (const [name, types] of from) to.set(name, new Set(types));
}

export function variableTypes(
  steps: Step[],
  defines: Record<string, Step[]>,
  vars = new Map<string, Types>(),
  // A define's effect on the types so far, so a define used many times
  // isn't walked again for the same types.
  used = new Map<string, Map<string, Types>>(),
) {
  const add = (name: string, types: Iterable<ValueType>) => {
    const set = vars.get(name) ?? new Set();
    for (const type of types) set.add(type);
    vars.set(name, set);
  };
  for (const step of steps) {
    if (step.op === "capture") {
      if ("pattern" in step)
        step.groups.forEach((group) => add(group, ["text"]));
      else if ("until" in step) add(step.name, ["text"]);
      else add(step.name, step.match.map(matcherType));
    } else if (step.op === "let") {
      add(step.name, exprTypes(step.expr, vars));
    } else if (step.op === "use") {
      const key = stateKey(step.name, vars);
      let after = used.get(key);
      if (!after) {
        after = new Map();
        copyTypes(vars, after);
        variableTypes(defines[step.name] ?? [], defines, after, used);
        used.set(key, after);
      }
      copyTypes(after, vars);
    } else if (step.op === "optional") {
      variableTypes(step.steps, defines, vars, used);
    } else if (step.op === "either") {
      step.branches.forEach((branch) =>
        variableTypes(branch, defines, vars, used),
      );
    }
  }
  return vars;
}

// A recipe that leaves out a field the host needs (`found` is null), or
// gives it a value of the wrong type. An empty `found` is an expression
// with no type at all, like `"x" - "y"`.
export type ContractWarning = {
  recipe: string;
  field: string;
  needs: ValueType | "any";
  found: ValueType[] | null;
};

function recipeWarnings(
  recipe: Recipe,
  file: CompiledFile,
  contract: Contract,
): ContractWarning[] {
  const warnings: ContractWarning[] = [];
  const vars = variableTypes(recipe.steps, file.defines);
  for (const field of contract) {
    if (!Object.hasOwn(recipe.output, field.name)) {
      if (field.required)
        warnings.push({
          recipe: recipe.name,
          field: field.name,
          needs: field.type,
          found: null,
        });
      continue;
    }
    const out = recipe.output[field.name];
    const types =
      "message" in out
        ? new Set<ValueType>(["text"])
        : exprTypes(out.value, vars);
    if (field.type !== "any" && !types.has(field.type)) {
      warnings.push({
        recipe: recipe.name,
        field: field.name,
        needs: field.type,
        found: [...types],
      });
    }
  }
  return warnings;
}

// Warnings for whoever writes the recipes; the file still compiles.
export function checkAhead(
  file: CompiledFile,
  contract: Contract,
): ContractWarning[] {
  return file.recipes
    .filter((recipe) => recipe.status === "supported")
    .flatMap((recipe) => recipeWarnings(recipe, file, contract));
}
