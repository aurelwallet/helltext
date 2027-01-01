import type { CompiledFile, Pattern, Step } from "../compiled";
import { FUNCTIONS } from "../compiled";
import { isName } from "../compiler/cursor";
import { checkPattern } from "../compiler/pattern";
import {
  isCurrencyCode,
  isSlug,
  isZone,
  nameAlternatives,
} from "../compiler/values";
import { LIMITS } from "../limits";
import { parseNumberFormat } from "../number-format";
import { LANGUAGE_VERSION } from "../version";

// SPEC.md section 18: a compiled file is checked when it's loaded, so a
// broken or altered file can't make the engine misbehave.

export type LoadResult =
  | { ok: true; file: CompiledFile }
  | { ok: false; reason: string; errors: string[] };

type Check = (value: unknown, path: string, errors: string[]) => void;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function object(
  required: Record<string, Check>,
  optional: Record<string, Check> = {},
): Check {
  return (value, path, errors) => {
    if (!isObject(value)) {
      errors.push(`${path}: expected an object`);
      return;
    }
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(required, key) && !Object.hasOwn(optional, key)) {
        errors.push(`${path}.${key}: unknown key`);
      }
    }
    for (const [key, check] of Object.entries(required)) {
      if (!Object.hasOwn(value, key)) errors.push(`${path}.${key}: missing`);
      else check(value[key], `${path}.${key}`, errors);
    }
    for (const [key, check] of Object.entries(optional)) {
      if (Object.hasOwn(value, key))
        check(value[key], `${path}.${key}`, errors);
    }
  };
}

const string: Check = (value, path, errors) => {
  if (typeof value !== "string") errors.push(`${path}: expected a string`);
};

const finite: Check = (value, path, errors) => {
  if (typeof value !== "number" || !Number.isFinite(value))
    errors.push(`${path}: expected a number`);
};

function integer(min: number, max = Number.MAX_SAFE_INTEGER): Check {
  return (value, path, errors) => {
    if (
      !Number.isInteger(value) ||
      (value as number) < min ||
      (value as number) > max
    ) {
      errors.push(`${path}: expected a whole number from ${min} to ${max}`);
    }
  };
}

const yes: Check = (value, path, errors) => {
  if (value !== true) errors.push(`${path}: expected true`);
};

function oneOf(...allowed: unknown[]): Check {
  return (value, path, errors) => {
    if (!allowed.includes(value))
      errors.push(
        `${path}: expected one of ${allowed.map((a) => JSON.stringify(a)).join(", ")}`,
      );
  };
}

function satisfies(test: (value: string) => boolean, what: string): Check {
  return (value, path, errors) => {
    if (typeof value !== "string" || !test(value))
      errors.push(`${path}: expected ${what}`);
  };
}

function array(item: Check, min = 0): Check {
  return (value, path, errors) => {
    if (!Array.isArray(value)) {
      errors.push(`${path}: expected an array`);
      return;
    }
    if (value.length < min)
      errors.push(`${path}: expected at least ${min} items`);
    value.forEach((entry, index) => item(entry, `${path}[${index}]`, errors));
  };
}

function exactly(length: number, item: Check): Check {
  return (value, path, errors) => {
    array(item)(value, path, errors);
    if (Array.isArray(value) && value.length !== length)
      errors.push(`${path}: expected ${length} items`);
  };
}

const range: Check = (value, path, errors) => {
  exactly(2, integer(1))(value, path, errors);
  if (Array.isArray(value) && value[0] > value[1])
    errors.push(`${path}: the range is backwards`);
};

// Exactly one of the keys picks the shape.
function variant(cases: Record<string, Check>, what: string): Check {
  return (value, path, errors) => {
    const keys = isObject(value)
      ? Object.keys(cases).filter((key) => Object.hasOwn(value, key))
      : [];
    if (keys.length !== 1) {
      errors.push(`${path}: expected ${what}`);
      return;
    }
    cases[keys[0]](value, path, errors);
  };
}

function byOp(cases: Record<string, Check>, what: string): Check {
  return (value, path, errors) => {
    const op = isObject(value) ? value.op : undefined;
    if (typeof op !== "string" || !Object.hasOwn(cases, op)) {
      errors.push(`${path}: expected ${what}`);
      return;
    }
    cases[op](value, path, errors);
  };
}

const name = satisfies(isName, "a name");
const currency = satisfies(isCurrencyCode, "a currency code");
const format = satisfies(
  (v) => parseNumberFormat(v) !== null,
  "a number format",
);
const zone = satisfies(isZone, "a time zone");
const order = oneOf("day-first", "month-first");
const nonEmpty = satisfies((v) => v !== "", "a non-empty string");

const patternShape = object({
  source: string,
  flags: satisfies(
    (f) => /^(?!.*(.).*\1)[isu]*$/.test(f),
    "flags from i, s and u",
  ),
});

const pattern: Check = (value, path, errors) => {
  const before = errors.length;
  patternShape(value, path, errors);
  if (errors.length > before) return;
  const { source, flags } = value as Pattern;
  const check = checkPattern(source, flags);
  if (!check.ok) errors.push(`${path}: ${check.message}`);
};

const national = object({
  country: satisfies((v) => /^[1-9]\d{0,2}$/.test(v), "a country calling code"),
  trunk: satisfies((v) => /^\d{1,2}$/.test(v), "a trunk prefix"),
});

const matcher: Check = variant(
  {
    words: object({ words: array(nonEmpty, 1) }, { fuzzy: yes }),
    code: object({
      code: object(
        {},
        {
          length: range,
          caps: yes,
          letters: yes,
          digits: yes,
          mixed: yes,
          ascii: yes,
        },
      ),
    }),
    number: object({
      number: object(
        {},
        { format, integer: yes, signed: yes, min: finite, max: finite },
      ),
    }),
    money: object({
      money: object(
        {},
        {
          currency,
          mark: oneOf("required", "none"),
          marks: array(nonEmpty, 1),
          format,
          signed: yes,
          negative: array(nonEmpty, 1),
        },
      ),
    }),
    date: object({ date: object({}, { order, yearOptional: yes }) }),
    time: object({
      time: object(
        {},
        { clock: oneOf("12h", "24h", "either"), compact: yes, zone: yes },
      ),
    }),
    phone: object({ phone: object({}, { national, digits: range }) }),
    word: object({ word: object({ min: integer(1), max: integer(1) }) }),
    pattern: object({ pattern }),
    end: object({ end: yes }),
  },
  "a matcher",
);

const matchers = array(matcher, 1);

const literal: Check = (value, path, errors) => {
  if (value !== null && typeof value !== "string" && typeof value !== "boolean")
    finite(value, path, errors);
};

let depth = 0;

const expr: Check = (value, path, errors) => {
  if (depth >= LIMITS.expressionDepth) {
    errors.push(
      `${path}: expressions nested more than ${LIMITS.expressionDepth} deep`,
    );
    return;
  }
  depth++;
  try {
    exprAt(value, path, errors);
  } finally {
    depth--;
  }
};

const exprAt: Check = (value, path, errors) => {
  if (isObject(value) && Object.hasOwn(value, "value"))
    return object({ value: literal })(value, path, errors);
  if (isObject(value) && Object.hasOwn(value, "var"))
    return object({ var: name })(value, path, errors);
  if (isObject(value) && Object.hasOwn(value, "call")) {
    object({ call: oneOf(...Object.keys(FUNCTIONS)), args: array(expr) })(
      value,
      path,
      errors,
    );
    const call = value.call as keyof typeof FUNCTIONS;
    if (Object.hasOwn(FUNCTIONS, call) && Array.isArray(value.args)) {
      const [min, max] = FUNCTIONS[call];
      if (value.args.length < min || value.args.length > max)
        errors.push(`${path}.args: wrong number of arguments for ${call}`);
    }
    return;
  }
  const binary = object({ op: string, left: expr, right: expr });
  const unary = object({ op: string, arg: expr });
  byOp(
    {
      ...Object.fromEntries(
        ["+", "-", "*", "and", "or", "=", "!=", "<", "<=", ">", ">="].map(
          (op) => [op, binary],
        ),
      ),
      neg: unary,
      not: unary,
      range: object({ op: string, arg: expr, min: finite, max: finite }),
      in: object({ op: string, arg: expr, values: array(literal) }),
    },
    "an expression",
  )(value, path, errors);
};

const step: Check = (value, path, errors) => {
  const base = { line: integer(1), op: string };
  byOp(
    {
      expect: object({ ...base, match: matchers }),
      find: object({ ...base, match: matchers }, { within: integer(1) }),
      capture: (v, p, e) => {
        if (isObject(v) && Object.hasOwn(v, "pattern")) {
          object({ ...base, pattern, groups: array(name, 1) })(v, p, e);
        } else if (isObject(v) && Object.hasOwn(v, "until")) {
          object({ ...base, name, until: matchers })(v, p, e);
        } else {
          object({ ...base, name, match: matchers })(v, p, e);
        }
      },
      skip: (v, p, e) =>
        object(
          isObject(v) && Object.hasOwn(v, "words")
            ? { ...base, words: integer(1) }
            : { ...base, match: matchers },
        )(v, p, e),
      check: object({ ...base, expr }),
      let: object({ ...base, name, expr }),
      use: object({ ...base, name }),
      optional: object({ ...base, steps: array(step, 1) }),
      either: object({ ...base, branches: array(array(step, 1), 2) }),
    },
    "a step",
  )(value, path, errors);
};

const test: Check = (value, path, errors) => {
  const not = { not: yes };
  variant(
    {
      contains: object({ contains: matchers }, not),
      startsWith: object({ startsWith: matchers }, not),
      matches: object({ matches: pattern }, not),
    },
    "a when test",
  )(value, path, errors);
};

const field: Check = (value, path, errors) => {
  if (isObject(value) && Object.hasOwn(value, "message")) {
    object({ line: integer(1), message: object({}, { until: matchers }) })(
      value,
      path,
      errors,
    );
  } else {
    object({ line: integer(1), value: expr }, { if: expr })(
      value,
      path,
      errors,
    );
  }
};

const slug = satisfies(isSlug, "an id like send-to-till");

const stacksOn = object({
  plugin: slug,
  ability: slug,
  match: array(
    object({ field: name, op: oneOf("equals", "contains"), value: expr }),
    1,
  ),
});

function record(item: Check): Check {
  return (value, path, errors) => {
    if (!isObject(value)) {
      errors.push(`${path}: expected an object`);
      return;
    }
    for (const [key, entry] of Object.entries(value)) {
      name(key, `${path}.${key}`, errors);
      item(entry, `${path}.${key}`, errors);
    }
  };
}

const names = (count: number) =>
  exactly(
    count,
    array(
      satisfies(
        (v) => nameAlternatives(v)?.length === 1,
        "a name of three or more letters",
      ),
      1,
    ),
  );

const words = array(
  satisfies((v) => v !== "" && !v.includes(" ") && !v.includes("/"), "a word"),
  1,
);

const file = object({
  language: integer(1),
  defaults: object(
    {},
    {
      currency,
      timezone: zone,
      dates: order,
      numbers: format,
      months: names(12),
      weekdays: names(7),
      meridiem: exactly(2, words),
      phones: national,
      pivot: integer(1000, 9999),
    },
  ),
  defines: record(array(step, 1)),
  recipes: array(
    object(
      {
        name,
        line: integer(1),
        status: oneOf("supported", "coming"),
        when: array(test),
        steps: array(step),
        output: record(field),
      },
      { stacksOn },
    ),
    1,
  ),
});

// --- What the structure can't say ---

function walk(
  steps: Step[],
  visit: (step: Step, depth: number) => void,
  depth = 0,
): void {
  for (const s of steps) {
    visit(s, depth);
    if (s.op === "optional") walk(s.steps, visit, depth + 1);
    if (s.op === "either") s.branches.forEach((b) => walk(b, visit, depth + 1));
  }
}

function semantics(compiled: CompiledFile, errors: string[]): void {
  const defines = compiled.defines;
  const uses = (steps: Step[]) => {
    const found: string[] = [];
    walk(steps, (s) => s.op === "use" && found.push(s.name));
    return found;
  };
  const all = [
    ...Object.entries(defines).map(
      ([n, steps]) => [`defines.${n}`, steps] as const,
    ),
    ...compiled.recipes.map((r, i) => [`recipes[${i}]`, r.steps] as const),
  ];
  for (const [path, steps] of all) {
    for (const target of uses(steps)) {
      if (!Object.hasOwn(defines, target))
        errors.push(`${path}: uses a missing define "${target}"`);
    }
    walk(steps, (s) => {
      if (s.op === "capture" && "pattern" in s) {
        const check = checkPattern(s.pattern.source, s.pattern.flags);
        if (check.ok && check.groups.join() !== s.groups.join()) {
          errors.push(
            `${path}: line ${s.line} lists groups that aren't the pattern's`,
          );
        }
      }
    });
  }
  if (errors.length > 0) return;

  const done = new Set<string>();
  const visiting = new Set<string>();
  const cycle = (n: string): boolean => {
    if (done.has(n)) return false;
    if (visiting.has(n)) return true;
    visiting.add(n);
    const found = uses(defines[n]).some(cycle);
    visiting.delete(n);
    done.add(n);
    return found;
  };
  for (const n of Object.keys(defines)) {
    if (cycle(n)) {
      errors.push(`defines.${n}: uses itself`);
      return;
    }
  }

  if (compiled.recipes.length > LIMITS.recipesPerFile)
    errors.push(`recipes: more than ${LIMITS.recipesPerFile}`);
  // Worked out once per define, with the count stopping just past the
  // limit, so defines that use each other many times stay quick.
  type Summary = { count: number; deepest: number; vars: Set<string> };
  const summaries = new Map<string, Summary>();
  const summarize = (steps: Step[]): Summary => {
    const summary: Summary = { count: 0, deepest: 0, vars: new Set() };
    const add = (n: number) => {
      summary.count = Math.min(summary.count + n, LIMITS.stepsPerRecipe + 1);
    };
    walk(steps, (s, d) => {
      add(1);
      if (s.op === "optional" || s.op === "either")
        summary.deepest = Math.max(summary.deepest, d + 1);
      if (s.op === "capture")
        ("pattern" in s ? s.groups : [s.name]).forEach((g) =>
          summary.vars.add(g),
        );
      if (s.op === "let") summary.vars.add(s.name);
      if (s.op === "use") {
        const inner = summaryOf(s.name);
        add(inner.count);
        summary.deepest = Math.max(summary.deepest, d + inner.deepest);
        for (const v of inner.vars) {
          if (summary.vars.size > LIMITS.variablesPerRecipe) break;
          summary.vars.add(v);
        }
      }
    });
    return summary;
  };
  const summaryOf = (name: string): Summary => {
    let found = summaries.get(name);
    if (!found) {
      found = summarize(defines[name]);
      summaries.set(name, found);
    }
    return found;
  };

  compiled.recipes.forEach((recipe, i) => {
    const { count, deepest, vars } = summarize(recipe.steps);
    const path = `recipes[${i}]`;
    if (recipe.stacksOn) {
      if (compiled.language < 2)
        errors.push(`${path}.stacksOn: needs language 2`);
      const equals = recipe.stacksOn.match
        .filter((m) => m.op === "equals")
        .map((m) => m.field);
      if (new Set(equals).size !== equals.length)
        errors.push(`${path}.stacksOn: a field compared with equals twice`);
    }
    if (count > LIMITS.stepsPerRecipe)
      errors.push(`${path}: more than ${LIMITS.stepsPerRecipe} steps`);
    if (deepest > LIMITS.nesting)
      errors.push(`${path}: nested more than ${LIMITS.nesting} levels`);
    if (vars.size > LIMITS.variablesPerRecipe)
      errors.push(`${path}: more than ${LIMITS.variablesPerRecipe} variables`);
  });
}

export function load(json: unknown): LoadResult {
  const language = isObject(json) ? json.language : undefined;
  if (typeof language === "number" && language > LANGUAGE_VERSION) {
    return { ok: false, reason: "needs a newer version", errors: [] };
  }
  const errors: string[] = [];
  try {
    file(json, "file", errors);
    if (errors.length === 0) semantics(json as CompiledFile, errors);
  } catch {
    // A shape too deep to walk.
    return { ok: false, reason: "not a valid compiled file", errors: [] };
  }
  if (errors.length > 0)
    return { ok: false, reason: "not a valid compiled file", errors };
  return { ok: true, file: json as CompiledFile };
}
