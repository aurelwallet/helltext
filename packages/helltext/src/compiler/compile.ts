import type {
  CompiledFile,
  Defaults,
  Field,
  Matcher,
  Recipe,
  StackLine,
  StacksOn,
  Step,
  Test,
} from "../compiled";
import { LIMITS } from "../limits";
import { exprTypes, variableTypes } from "../runner/contract";
import { LANGUAGE_VERSION } from "../version";
import { Cursor, describe, isName } from "./cursor";
import { expression } from "./expressions";
import { LineError, type Token } from "./lexer";
import { readLines, type CompileError, type Line } from "./lines";
import {
  alternatives,
  currencyCode,
  numberFormat,
  pattern,
  phones,
} from "./matchers";
import { checkPattern } from "./pattern";
import { DATE_ORDERS, isSlug, isZone, nameAlternatives } from "./values";

export type { CompileError };

export type CompileResult =
  { ok: true; file: CompiledFile } | { ok: false; errors: CompileError[] };

type Read = { name: string; line: number; column: number };

type Summary = {
  count: number;
  levels: number;
  sets: Set<string>;
  reads: Set<Read>;
};

export const STEPS = [
  "expect",
  "find",
  "capture",
  "skip",
  "optional",
  "either",
  "check",
  "let",
  "use",
];

// A plugin or ability id, as one run of tokens: `send-to-paybill`, `bank-2`.
function slug(c: Cursor, what: string): string {
  const first = c.peek();
  if (first?.kind !== "word") {
    c.fail(`expected ${what}, found ${describe(first)}`);
  }
  let text = "";
  let end = first.col;
  for (;;) {
    const token = c.peek();
    if (!token || token.col !== end) break;
    if (token.kind === "string" || token.kind === "pattern") break;
    c.next(what);
    text += token.text;
    end = token.col + token.text.length;
  }
  if (!isSlug(text)) {
    c.fail(
      `"${text}" isn't ${what}: lowercase letters, digits and dashes, like send-to-till`,
      first,
    );
  }
  return text;
}

function firstWord(line: Line): string | null {
  const [token] = line.tokens;
  return token?.kind === "word" ? token.text : null;
}

class Compiler {
  readonly errors: CompileError[] = [];
  // What each step, field and recipe reads, and where `use` names a define.
  readonly reads = new Map<object, Read[]>();
  readonly summaries = new Map<string, Summary>();
  readonly useColumns = new Map<Step, number>();
  readonly stackAt = new Map<StackLine, { line: number; column: number }>();
  version = LANGUAGE_VERSION;

  error(line: number, column: number, message: string): void {
    this.errors.push({ line, column, message });
  }

  // Runs `read` on one line; a problem becomes an error and undefined.
  attempt<T>(line: Line, read: (c: Cursor) => T): T | undefined {
    if (line.broken) return undefined;
    const c = new Cursor(line.tokens, line.end);
    try {
      const result = read(c);
      if (c.reads.length > 0 && result && typeof result === "object") {
        this.reads.set(
          result,
          c.reads.map((r) => ({ ...r, line: line.line })),
        );
      }
      return result;
    } catch (error) {
      if (!(error instanceof LineError)) throw error;
      this.error(line.line, error.column, error.message);
      return undefined;
    }
  }

  noBlock(line: Line): void {
    const [child] = line.children;
    if (child) {
      this.error(child.line, 1, "unexpected indented block");
    }
  }

  block(line: Line, what: string): Line[] {
    if (line.children.length === 0 && !line.broken) {
      this.error(
        line.line,
        line.end,
        `${what} needs at least one indented step`,
      );
    }
    return line.children;
  }

  // --- the file ---

  file(source: string): CompiledFile {
    const roots = readLines(source, this.errors);
    const file: CompiledFile = {
      language: LANGUAGE_VERSION,
      defaults: {},
      defines: {},
      recipes: [],
    };
    const defines = new Map<string, Step[]>();
    const recipeNames = new Set<string>();

    const [head, ...rest] = roots;
    if (head && firstWord(head) === "language") {
      this.noBlock(head);
      const version = this.attempt(head, (c: Cursor) => this.language(c));
      if (version !== undefined) file.language = this.version = version;
    } else {
      this.error(
        head?.line ?? 1,
        1,
        "a recipe file starts with its language: language 2",
      );
    }

    let phase: "defaults" | "defines" | "recipes" = "defaults";
    let sawDefaults = false;
    for (const root of head && firstWord(head) === "language" ? rest : roots) {
      if (root.broken) continue;
      const word = firstWord(root);
      if (word === "defaults") {
        if (sawDefaults || phase !== "defaults") {
          this.error(
            root.line,
            1,
            "defaults come once, before any define or recipe",
          );
        }
        sawDefaults = true;
        this.attempt(root, (c: Cursor) => {
          c.expectWord("defaults");
          c.end();
        });
        file.defaults = this.defaults(root.children);
      } else if (word === "define") {
        if (phase === "recipes") {
          this.error(root.line, 1, "define blocks come before the recipes");
        }
        phase = "defines";
        const name = this.attempt(root, (c: Cursor) => {
          c.expectWord("define");
          const name = c.name("a define name");
          c.end();
          return name;
        });
        const steps = this.steps(this.block(root, "define"));
        if (name === undefined) continue;
        if (defines.has(name)) {
          this.error(root.line, 8, `define ${name} is defined twice`);
        }
        defines.set(name, steps);
      } else if (word === "recipe") {
        phase = "recipes";
        const recipe = this.recipe(root);
        if (!recipe) continue;
        if (recipeNames.has(recipe.name)) {
          this.error(root.line, 8, `recipe ${recipe.name} is defined twice`);
        }
        recipeNames.add(recipe.name);
        file.recipes.push(recipe);
        if (file.recipes.length === LIMITS.recipesPerFile + 1) {
          this.error(
            root.line,
            1,
            `a file can hold at most ${LIMITS.recipesPerFile} recipes`,
          );
        }
      } else if (word === "language") {
        this.error(root.line, 1, "the language line comes once, at the top");
      } else {
        this.error(
          root.line,
          root.tokens[0].col,
          `expected defaults, define or recipe, found ${describe(root.tokens[0])}`,
        );
      }
    }

    if (file.recipes.length === 0 && this.errors.length === 0) {
      const last = roots[roots.length - 1];
      this.error(last?.line ?? 1, 1, "a recipe file needs at least one recipe");
    }
    for (const [name, steps] of defines) file.defines[name] = steps;
    if (this.errors.length === 0) this.check(file, defines);
    return file;
  }

  language(c: Cursor): number {
    c.expectWord("language");
    const version = c.number("the language version");
    c.end();
    if (!Number.isInteger(version.value) || version.value < 1) {
      c.fail("the language version is a whole number, like 1", version);
    }
    if (version.value > LANGUAGE_VERSION) {
      c.fail(
        `this file needs language ${version.value}; this engine reads up to language ${LANGUAGE_VERSION}`,
        version,
      );
    }
    return version.value;
  }

  // --- defaults (section 6) ---

  defaults(lines: Line[]): Defaults {
    const out: Defaults = {};
    const seen = new Set<string>();
    for (const line of lines) {
      this.noBlock(line);
      this.attempt(line, (c: Cursor) => {
        const head = c.peek();
        if (head?.kind !== "word") {
          c.fail(`expected a default, found ${describe(head)}`);
        }
        const name = head.text;
        c.next("a default");
        if (seen.has(name)) c.fail(`the default ${name} is set twice`, head);
        seen.add(name);
        this.default(c, head, out);
        c.end();
      });
    }
    return out;
  }

  default(c: Cursor, head: Token & { kind: "word" }, out: Defaults): void {
    const name = head.text;
    switch (name) {
      case "currency": {
        const code = c.string('a currency code, like "USD"');
        out.currency = currencyCode(code.value, code.col);
        return;
      }
      case "timezone": {
        const zone = c.string('a time zone, like "Europe/Berlin" or "+03:00"');
        if (!isZone(zone.value)) {
          c.fail(
            `"${zone.value}" isn't a time zone: use an offset like "+03:00" or a name like "Europe/Berlin"`,
            zone,
          );
        }
        out.timezone = zone.value;
        return;
      }
      case "dates": {
        const token = c.next(DATE_ORDERS.join(" or "));
        if (
          token.kind !== "word" ||
          !(DATE_ORDERS as readonly string[]).includes(token.text)
        ) {
          c.fail(
            `dates must be ${DATE_ORDERS.join(" or ")}, not ${describe(token)}`,
            token,
          );
        }
        out.dates = token.text as Defaults["dates"];
        return;
      }
      case "numbers": {
        const format = c.string('a number format, like "1,234.56"');
        out.numbers = numberFormat(format.value, format.col);
        return;
      }
      case "months":
        out.months = this.names(c, 12, "months", "January");
        return;
      case "weekdays":
        out.weekdays = this.names(c, 7, "weekdays", "Monday");
        return;
      case "meridiem": {
        const am = this.meridiem(c, 'the AM words, like "am/a.m."');
        const pm = this.meridiem(c, 'the PM words, like "pm/p.m."');
        out.meridiem = [am, pm];
        return;
      }
      case "phones": {
        c.expectWord("country");
        const country = c.string('a country calling code, like "44"');
        c.expectWord("trunk");
        const trunk = c.string('a trunk prefix, like "0"');
        out.phones = phones(country.value, country.col, trunk.value, trunk.col);
        return;
      }
      case "pivot": {
        const year = c.number("a year, like 1970");
        if (!/^\d{4}$/.test(year.text)) {
          c.fail("pivot is a four-digit year, like 1970", year);
        }
        out.pivot = year.value;
        return;
      }
      default:
        c.fail(
          `unknown default "${name}": use currency, timezone, dates, numbers, months, weekdays, meridiem, phones or pivot`,
          head,
        );
    }
  }

  names(c: Cursor, count: number, what: string, firstName: string): string[][] {
    const list: string[][] = [];
    while (c.peek()?.kind === "string") {
      const token = c.string("a name");
      const names = nameAlternatives(token.value);
      if (!names) {
        c.fail(
          `"${token.value}" isn't a name list: names of three or more letters, separated by /`,
          token,
        );
      }
      list.push(names);
    }
    if (list.length !== count) {
      c.fail(
        `${what} needs ${count} names, ${firstName} first; found ${list.length}`,
      );
    }
    return list;
  }

  meridiem(c: Cursor, what: string): string[] {
    const token = c.string(what);
    const words = token.value.split("/").map((w) => w.trim());
    if (words.some((w) => w === "" || w.includes(" "))) {
      c.fail(`"${token.value}" isn't a list of words separated by /`, token);
    }
    return words;
  }

  // --- recipes (section 5, 10, 11.10) ---

  recipe(line: Line): Recipe | undefined {
    const name = this.attempt(line, (c: Cursor) => {
      c.expectWord("recipe");
      const name = c.name("a recipe name");
      c.end();
      return name;
    });
    const recipe: Recipe = {
      name: name ?? "",
      line: line.line,
      status: "supported",
      when: [],
      steps: [],
      output: {},
    };
    let phase: "status" | "when" | "steps" | "output" | "stacks" = "status";
    let sawOutput = false;
    let sawStacks = false;
    const stepLines: Line[] = [];
    for (const child of line.children) {
      if (child.broken) {
        if (phase === "steps") stepLines.push(child);
        continue;
      }
      const word = firstWord(child);
      if (word === "status") {
        if (phase !== "status") {
          this.error(child.line, 1, "status comes first in a recipe");
        }
        this.noBlock(child);
        const status = this.attempt(child, (c: Cursor) => {
          c.expectWord("status");
          const token = c.next("supported or coming");
          if (
            token.kind !== "word" ||
            (token.text !== "supported" && token.text !== "coming")
          ) {
            c.fail(
              `status must be supported or coming, not ${describe(token)}`,
              token,
            );
          }
          c.end();
          return token.text as Recipe["status"];
        });
        if (status) recipe.status = status;
        phase = "when";
      } else if (word === "when") {
        if (phase === "steps" || phase === "output" || phase === "stacks") {
          this.error(child.line, 1, "when lines come before the steps");
        }
        this.noBlock(child);
        const tests = this.attempt(child, (c: Cursor) => this.when(c));
        if (tests) recipe.when.push(...tests);
        if (phase === "status") phase = "when";
      } else if (word === "output") {
        if (sawOutput) {
          this.error(child.line, 1, "a recipe has one output block");
        }
        sawOutput = true;
        this.attempt(child, (c: Cursor) => {
          c.expectWord("output");
          c.end();
        });
        recipe.output = this.output(child.children);
        phase = "output";
      } else if (word === "stacks") {
        if (sawStacks) {
          this.error(child.line, 1, "a recipe stacks on one base");
        } else if (!sawOutput) {
          this.error(child.line, 1, "stacks on comes after output");
        } else if (this.version < 2) {
          this.error(
            child.line,
            1,
            "stacks on needs language 2: start the file with language 2",
          );
        }
        const stacksOn = this.stacksOn(child);
        if (stacksOn && !sawStacks) recipe.stacksOn = stacksOn;
        sawStacks = true;
        phase = "stacks";
      } else {
        if (sawOutput) {
          this.error(child.line, 1, "steps can't come after output");
        }
        phase = "steps";
        stepLines.push(child);
      }
    }
    recipe.steps = this.steps(stepLines);
    return name === undefined ? undefined : recipe;
  }

  when(c: Cursor): Test[] {
    c.expectWord("when");
    const tests: Test[] = [];
    do {
      const negate = c.word("not");
      let test: Test;
      if (c.word("contains")) {
        test = { contains: alternatives(c) };
      } else if (c.word("starts")) {
        c.expectWord("with");
        test = { startsWith: alternatives(c) };
      } else if (c.word("matches")) {
        const token = c.peek();
        if (token?.kind !== "pattern") {
          c.fail(`matches needs a pattern, found ${describe(token)}`);
        }
        c.next("a pattern");
        test = { matches: pattern(token) };
      } else {
        c.fail(
          `expected contains, starts with or matches, found ${describe(c.peek())}`,
        );
      }
      tests.push(negate ? { not: true, ...test } : test);
    } while (c.word("and"));
    c.end();
    return tests;
  }

  // --- steps (section 11) ---

  steps(lines: Line[]): Step[] {
    const steps: Step[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.broken) continue;
      const word = firstWord(line);
      if (word === "or") {
        this.error(line.line, 1, "or goes after an either block");
        continue;
      }
      if (word === "either") {
        const branches: Step[][] = [];
        this.attempt(line, (c: Cursor) => {
          c.expectWord("either");
          c.end();
        });
        branches.push(this.steps(this.block(line, "either")));
        while (lines[i + 1] && firstWord(lines[i + 1]) === "or") {
          const or = lines[++i];
          this.attempt(or, (c: Cursor) => {
            c.expectWord("or");
            c.end();
          });
          branches.push(this.steps(this.block(or, "or")));
        }
        if (branches.length === 1) {
          this.error(line.line, 1, "either needs at least one or");
        }
        steps.push({ line: line.line, op: "either", branches });
        continue;
      }
      if (word === "optional") {
        this.attempt(line, (c: Cursor) => {
          c.expectWord("optional");
          c.end();
        });
        steps.push({
          line: line.line,
          op: "optional",
          steps: this.steps(this.block(line, "optional")),
        });
        continue;
      }
      this.noBlock(line);
      const step = this.attempt(line, (c: Cursor) => this.step(c, line.line));
      if (step) steps.push(step);
    }
    return steps;
  }

  step(c: Cursor, line: number): Step {
    const head = c.peek();
    const word = head?.kind === "word" ? head.text : "";
    c.next("a step");
    let step: Step;
    switch (word) {
      case "expect":
        step = { line, op: "expect", match: alternatives(c) };
        break;
      case "find": {
        const match = alternatives(c);
        if (c.word("within")) {
          const within = c.count("a number of words");
          c.expectWord("words");
          step = { line, op: "find", match, within };
        } else {
          step = { line, op: "find", match };
        }
        break;
      }
      case "capture":
        step = this.capture(c, line);
        break;
      case "skip":
        if (c.peek()?.kind === "number" && c.isWord("words", 1)) {
          const count = c.count("a number of words");
          c.expectWord("words");
          step = { line, op: "skip", words: count };
        } else {
          step = { line, op: "skip", match: alternatives(c) };
        }
        break;
      case "check":
        step = { line, op: "check", expr: expression(c) };
        break;
      case "let": {
        const name = c.name("a variable name");
        c.expectSymbol("=");
        step = { line, op: "let", name, expr: expression(c) };
        break;
      }
      case "use": {
        const column = c.column();
        step = { line, op: "use", name: c.name("a define name") };
        this.useColumns.set(step, column);
        break;
      }
      default: {
        const where =
          word === "when" ||
          word === "status" ||
          word === "output" ||
          word === "stacks"
            ? `${word} goes directly in a recipe`
            : `expected a step (${STEPS.join(", ")}), found ${describe(head)}`;
        c.fail(where, head);
      }
    }
    c.end();
    return step;
  }

  capture(c: Cursor, line: number): Step {
    const token = c.peek();
    if (token?.kind === "pattern") {
      c.next("a pattern");
      const compiled = pattern(token);
      const check = checkPattern(token.source, token.flags);
      const groups = check.ok ? check.groups : [];
      if (groups.length === 0) {
        c.fail(
          "capture /…/ needs a named group, like (?<amount>…), or use capture name = /…/",
          token,
        );
      }
      for (const group of groups) {
        if (!isName(group)) {
          c.fail(
            `the group name "${group}" isn't a variable name: start with a lowercase letter, and don't use a reserved word`,
            token,
          );
        }
      }
      return { line, op: "capture", pattern: compiled, groups };
    }
    const name = c.name("a variable name");
    c.expectSymbol("=");
    if (c.word("text")) {
      c.expectWord("until");
      return { line, op: "capture", name, until: alternatives(c) };
    }
    const column = c.column();
    const match = alternatives(c);
    if (match.some((m: Matcher) => "end" in m)) {
      c.fail("end has no value to capture", {
        kind: "symbol",
        text: "end",
        col: column,
      });
    }
    return { line, op: "capture", name, match };
  }

  // --- output (section 14) ---

  output(lines: Line[]): Record<string, Field> {
    const output: Record<string, Field> = {};
    for (const line of lines) {
      this.noBlock(line);
      this.attempt(line, (c: Cursor) => {
        const head = c.peek();
        const name = c.name("a field name");
        if (Object.hasOwn(output, name)) {
          c.fail(`the field ${name} is set twice`, head);
        }
        c.expectSymbol("=");
        let field: Field;
        if (c.word("message")) {
          field = c.word("until")
            ? { line: line.line, message: { until: alternatives(c) } }
            : { line: line.line, message: {} };
        } else {
          const value = expression(c);
          field = c.word("if")
            ? { line: line.line, value, if: expression(c) }
            : { line: line.line, value };
        }
        c.end();
        output[name] = field;
        return field;
      });
    }
    return output;
  }

  // --- stacks (section 14.2) ---

  stacksOn(line: Line): StacksOn | undefined {
    const head = this.attempt(line, (c: Cursor) => {
      c.expectWord("stacks");
      c.expectWord("on");
      const plugin = slug(c, "a plugin id");
      const ability = slug(c, "an ability id");
      c.end();
      return { plugin, ability };
    });
    if (line.children.length === 0 && !line.broken) {
      this.error(
        line.line,
        line.end,
        "stacks on needs at least one line, like base.sourceId = code",
      );
    }
    const match: StackLine[] = [];
    const equals = new Set<string>();
    for (const child of line.children) {
      this.noBlock(child);
      const entry = this.attempt(child, (c: Cursor) => {
        const base = c.peek();
        c.expectWord("base");
        const dot = c.peek();
        c.expectSymbol(".");
        const head = c.peek();
        const field = c.name("a field name");
        if (dot!.col !== base!.col + 4 || head!.col !== dot!.col + 1) {
          c.fail(`write base.${field} without spaces`, base);
        }
        let op: StackLine["op"];
        if (c.symbol("=")) op = "equals";
        else if (c.word("contains")) op = "contains";
        else c.fail(`expected "=" or contains, found ${describe(c.peek())}`);
        if (op === "equals" && equals.has(field)) {
          c.fail(`base.${field} is compared with = twice`, base);
        }
        const column = c.column();
        const entry: StackLine = { field, op, value: expression(c) };
        c.end();
        if (op === "equals") equals.add(field);
        this.stackAt.set(entry, { line: child.line, column });
        return entry;
      });
      if (entry) match.push(entry);
    }
    return head && match.length > 0 ? { ...head, match } : undefined;
  }

  // --- checks across the file (sections 11.9, 17) ---

  check(file: CompiledFile, defines: Map<string, Step[]>): void {
    const uses = (steps: Step[]): Step[] =>
      steps.flatMap((step) =>
        step.op === "use"
          ? [step]
          : step.op === "optional"
            ? uses(step.steps)
            : step.op === "either"
              ? step.branches.flatMap(uses)
              : [],
      );

    const all = [...defines.values(), ...file.recipes.map((r) => r.steps)];
    for (const step of all.flatMap(uses)) {
      if (step.op === "use" && !defines.has(step.name)) {
        this.error(
          step.line,
          this.useColumns.get(step) ?? 1,
          `there's no define ${step.name}`,
        );
      }
    }
    if (this.errors.length > 0) return;

    // Cycles: a define that reaches itself through `use`.
    const state = new Map<string, "visiting" | "done">();
    const visit = (name: string, path: string[]): void => {
      if (state.get(name) === "done") return;
      state.set(name, "visiting");
      for (const step of uses(defines.get(name)!)) {
        if (step.op !== "use") continue;
        if (state.get(step.name) === "visiting") {
          const cycle = [
            ...path.slice(path.indexOf(step.name)),
            name,
            step.name,
          ];
          const through = cycle.slice(1, -1);
          this.error(
            step.line,
            this.useColumns.get(step) ?? 1,
            cycle[0] === name
              ? `define ${name} uses itself`
              : `define ${step.name} uses itself through ${through.join(", ")}`,
          );
          continue;
        }
        visit(step.name, [...path, name]);
      }
      state.set(name, "done");
    };
    for (const name of defines.keys()) visit(name, []);
    if (this.errors.length > 0) return;

    for (const recipe of file.recipes) this.checkRecipe(recipe, defines);
  }

  // What a run of steps sets and reads, and how many steps and levels it
  // takes. A define's is worked out once, so defines that use each other
  // many times stay quick.
  summarize(steps: Step[], defines: Map<string, Step[]>): Summary {
    const summary: Summary = {
      count: 0,
      levels: 0,
      sets: new Set(),
      reads: new Set(),
    };
    const walk = (steps: Step[], depth: number): void => {
      for (const step of steps) {
        summary.count++;
        for (const read of this.reads.get(step) ?? []) summary.reads.add(read);
        switch (step.op) {
          case "capture":
            if ("name" in step) summary.sets.add(step.name);
            else step.groups.forEach((g) => summary.sets.add(g));
            break;
          case "let":
            summary.sets.add(step.name);
            break;
          case "use": {
            const inner = this.summaryOf(step.name, defines);
            summary.count += inner.count;
            summary.levels = Math.max(summary.levels, depth + inner.levels);
            for (const set of inner.sets) summary.sets.add(set);
            for (const read of inner.reads) summary.reads.add(read);
            break;
          }
          case "optional":
          case "either":
            summary.levels = Math.max(summary.levels, depth + 1);
            if (step.op === "optional") walk(step.steps, depth + 1);
            else step.branches.forEach((b) => walk(b, depth + 1));
            break;
        }
      }
    };
    walk(steps, 0);
    return summary;
  }

  summaryOf(name: string, defines: Map<string, Step[]>): Summary {
    let found = this.summaries.get(name);
    if (!found) {
      found = this.summarize(defines.get(name)!, defines);
      this.summaries.set(name, found);
    }
    return found;
  }

  // The first optional or either nested past the limit.
  tooDeep(
    steps: Step[],
    defines: Map<string, Step[]>,
    depth: number,
  ): Step | null {
    for (const step of steps) {
      if (step.op === "use") {
        const inner = this.summaryOf(step.name, defines);
        if (depth + inner.levels > LIMITS.nesting) {
          return this.tooDeep(defines.get(step.name)!, defines, depth);
        }
      } else if (step.op === "optional" || step.op === "either") {
        if (depth + 1 > LIMITS.nesting) return step;
        const branches = step.op === "optional" ? [step.steps] : step.branches;
        for (const branch of branches) {
          const found = this.tooDeep(branch, defines, depth + 1);
          if (found) return found;
        }
      }
    }
    return null;
  }

  checkRecipe(recipe: Recipe, defines: Map<string, Step[]>): void {
    const summary = this.summarize(recipe.steps, defines);
    const { count, sets } = summary;
    const reads = [...summary.reads];
    const deepest =
      summary.levels > LIMITS.nesting
        ? this.tooDeep(recipe.steps, defines, 0)
        : null;
    for (const field of Object.values(recipe.output)) {
      reads.push(...(this.reads.get(field) ?? []));
    }
    const stacked = recipe.stacksOn?.match ?? [];
    for (const entry of stacked) {
      reads.push(...(this.reads.get(entry) ?? []));
    }

    const name = recipe.name;
    if (deepest) {
      this.error(
        deepest.line,
        1,
        `optional and either nest at most ${LIMITS.nesting} levels deep (recipe ${name})`,
      );
    }
    if (count > LIMITS.stepsPerRecipe) {
      this.error(
        recipe.line,
        1,
        `recipe ${name} has ${count} steps; the limit is ${LIMITS.stepsPerRecipe}`,
      );
    }
    if (sets.size > LIMITS.variablesPerRecipe) {
      this.error(
        recipe.line,
        1,
        `recipe ${name} sets ${sets.size} variables; the limit is ${LIMITS.variablesPerRecipe}`,
      );
    }
    const reported = new Set<string>();
    for (const read of reads) {
      const key = `${read.line}:${read.column}`;
      if (sets.has(read.name) || reported.has(key)) continue;
      reported.add(key);
      this.error(
        read.line,
        read.column,
        `unknown variable "${read.name}": no step in recipe ${name} sets it`,
      );
    }

    const types = variableTypes(recipe.steps, Object.fromEntries(defines));
    for (const entry of stacked) {
      const found = exprTypes(entry.value, types);
      const { line, column } = this.stackAt.get(entry)!;
      if (found.size === 0) {
        this.error(line, column, `base.${entry.field} needs a value, not none`);
      } else if (entry.op === "contains" && !found.has("text")) {
        this.error(
          line,
          column,
          `base.${entry.field} contains needs text, but this is ${[...found].join(" or ")}`,
        );
      }
    }
  }
}

export function compile(source: string): CompileResult {
  const compiler = new Compiler();
  const file = compiler.file(source);
  if (compiler.errors.length === 0) return { ok: true, file };
  const errors = [...compiler.errors].sort(
    (a, b) => a.line - b.line || a.column - b.column,
  );
  return { ok: false, errors };
}

export function formatError(error: CompileError): string {
  return `line ${error.line}, column ${error.column}: ${error.message}`;
}
