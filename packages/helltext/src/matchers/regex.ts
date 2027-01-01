// SPEC.md sections 12.9 and 17: a backtracking matcher for the JavaScript
// pattern syntax that counts its steps, so a pattern that would run for a
// very long time stops at the limit instead. Each character test is the
// native RegExp for that one part, so classes, escapes and case folding
// behave exactly as JavaScript's do. Patterns reach here only after
// `new RegExp` has accepted them.

export class PatternTooSlow extends Error {
  // The step that was running, once known.
  line: number | "output" | null = null;

  constructor() {
    super("a pattern took too long");
  }
}

export type Budget = { steps: number };

type CharTest = (code: number) => boolean;

type Node =
  | { t: "char"; test: CharTest }
  | { t: "seq"; items: Node[] }
  | { t: "alt"; options: Node[] }
  | { t: "group"; index: number; body: Node }
  | { t: "look"; behind: boolean; negate: boolean; body: Node }
  | {
      t: "repeat";
      body: Node;
      min: number;
      max: number;
      greedy: boolean;
      firstGroup: number;
      groupCount: number;
    }
  | { t: "assert"; kind: "^" | "$" | "b" | "B" }
  | { t: "backref"; groups: number[] };

const testers = new Map<string, CharTest>();

function tester(source: string, flags: string): CharTest {
  const key = `${flags}/${source}`;
  let found = testers.get(key);
  if (found) return found;
  const re = new RegExp(`^(?:${source})$`, flags);
  const ascii = Array.from({ length: 128 }, (_, code) =>
    re.test(String.fromCharCode(code)),
  );
  const seen = new Map<number, boolean>();
  found = (code) => {
    if (code < 128) return ascii[code];
    let result = seen.get(code);
    if (result === undefined) {
      result = re.test(String.fromCodePoint(code));
      seen.set(code, result);
    }
    return result;
  };
  testers.set(key, found);
  return found;
}

function hex(code: number, unicode: boolean): string {
  const digits = code.toString(16);
  return unicode ? `\\u{${digits}}` : `\\u${digits.padStart(4, "0")}`;
}

// Capturing groups, counted as JavaScript does, and whether any is named.
function countGroups(source: string): { count: number; named: boolean } {
  let count = 0;
  let named = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") i++;
    else if (c === "[") {
      for (i++; i < source.length && source[i] !== "]"; i++) {
        if (source[i] === "\\") i++;
      }
    } else if (c === "(") {
      if (source[i + 1] !== "?") count++;
      else if (
        source[i + 2] === "<" &&
        source[i + 3] !== "=" &&
        source[i + 3] !== "!"
      ) {
        count++;
        named = true;
      }
    }
  }
  return { count, named };
}

const OCTAL = /[0-7]/;

class Parser {
  at = 0;
  groups = 0;
  readonly names = new Map<string, number[]>();
  readonly unicode: boolean;
  readonly total: number;
  readonly named: boolean;
  // Back-references by name, filled in once every group is known.
  readonly pending: { name: string; node: { groups: number[] } }[] = [];

  constructor(
    readonly source: string,
    readonly flags: string,
  ) {
    this.unicode = flags.includes("u");
    const { count, named } = countGroups(source);
    this.total = count;
    this.named = named;
  }

  peek(offset = 0): string {
    return this.source[this.at + offset] ?? "";
  }

  char(source: string): Node {
    return { t: "char", test: tester(source, this.flags) };
  }

  span(length: number): Node {
    const node = this.char(this.source.slice(this.at, this.at + length));
    this.at += length;
    return node;
  }

  parse(): Node {
    const node = this.alternatives();
    for (const { name, node: ref } of this.pending) {
      ref.groups.push(...(this.names.get(name) ?? []));
    }
    return node;
  }

  alternatives(): Node {
    const options = [this.sequence()];
    while (this.peek() === "|") {
      this.at++;
      options.push(this.sequence());
    }
    return options.length === 1 ? options[0] : { t: "alt", options };
  }

  sequence(): Node {
    const items: Node[] = [];
    while (this.at < this.source.length && !"|)".includes(this.peek())) {
      items.push(this.term());
    }
    return items.length === 1 ? items[0] : { t: "seq", items };
  }

  term(): Node {
    const firstGroup = this.groups + 1;
    const body = this.atom();
    const bounds = this.quantifier();
    if (!bounds) return body;
    const greedy = this.peek() !== "?";
    if (!greedy) this.at++;
    return {
      t: "repeat",
      body,
      ...bounds,
      greedy,
      firstGroup,
      groupCount: this.groups + 1 - firstGroup,
    };
  }

  quantifier(): { min: number; max: number } | null {
    const next = this.peek();
    if (next === "*") return this.skip(1, { min: 0, max: Infinity });
    if (next === "+") return this.skip(1, { min: 1, max: Infinity });
    if (next === "?") return this.skip(1, { min: 0, max: 1 });
    const braces = /^\{(\d+)(,(\d*))?\}/.exec(this.source.slice(this.at));
    if (!braces) return null;
    const min = Number(braces[1]);
    const max =
      braces[2] === undefined
        ? min
        : braces[3] === ""
          ? Infinity
          : Number(braces[3]);
    return this.skip(braces[0].length, { min, max });
  }

  skip<T>(length: number, value: T): T {
    this.at += length;
    return value;
  }

  atom(): Node {
    const next = this.peek();
    if (next === "(") return this.group();
    if (next === "^" || next === "$") {
      this.at++;
      return { t: "assert", kind: next };
    }
    if (next === ".") return this.span(1);
    if (next === "[") return this.charClass();
    if (next === "\\") return this.escape();
    const code = this.unicode
      ? this.source.codePointAt(this.at)!
      : this.source.charCodeAt(this.at);
    this.at += code > 0xffff ? 2 : 1;
    return this.char(hex(code, this.unicode));
  }

  group(): Node {
    const rest = this.source.slice(this.at + 1, this.at + 4);
    let look: { behind: boolean; negate: boolean } | null = null;
    let index = -1;
    if (rest.startsWith("?:")) this.at += 3;
    else if (rest.startsWith("?=") || rest.startsWith("?!")) {
      look = { behind: false, negate: rest[1] === "!" };
      this.at += 3;
    } else if (rest.startsWith("?<=") || rest.startsWith("?<!")) {
      look = { behind: true, negate: rest[2] === "!" };
      this.at += 4;
    } else if (rest.startsWith("?<")) {
      const end = this.source.indexOf(">", this.at);
      const name = this.source.slice(this.at + 3, end);
      index = ++this.groups;
      this.names.set(name, [...(this.names.get(name) ?? []), index]);
      this.at = end + 1;
    } else {
      index = ++this.groups;
      this.at++;
    }
    const body = this.alternatives();
    this.at++;
    if (look) return { t: "look", ...look, body };
    return index === -1 ? body : { t: "group", index, body };
  }

  charClass(): Node {
    let end = this.at + 1;
    while (end < this.source.length && this.source[end] !== "]") {
      end += this.source[end] === "\\" ? 2 : 1;
    }
    return this.span(end + 1 - this.at);
  }

  escape(): Node {
    const letter = this.peek(1);
    const rest = this.source.slice(this.at + 1);
    if (letter === "b" || letter === "B") {
      this.at += 2;
      return { t: "assert", kind: letter };
    }
    if (letter === "k" && (this.unicode || this.named)) {
      const end = this.source.indexOf(">", this.at);
      const node = { t: "backref" as const, groups: [] as number[] };
      this.pending.push({ name: this.source.slice(this.at + 3, end), node });
      this.at = end + 1;
      return node;
    }
    if (/[1-9]/.test(letter)) {
      const digits = /^\d+/.exec(rest)![0];
      if (this.unicode || Number(digits) <= this.total) {
        this.at += 1 + digits.length;
        return { t: "backref", groups: [Number(digits)] };
      }
      return this.span(1 + this.octalLength(rest));
    }
    if (letter === "0" && !this.unicode && OCTAL.test(rest[1] ?? "")) {
      return this.span(1 + this.octalLength(rest));
    }
    if ((letter === "p" || letter === "P") && this.unicode) {
      return this.span(this.source.indexOf("}", this.at) + 1 - this.at);
    }
    if (letter === "c") {
      if (/^c[A-Za-z]/.test(rest)) return this.span(3);
      this.at++;
      return this.char("\\\\");
    }
    if (letter === "x" && /^x[0-9A-Fa-f]{2}/.test(rest)) return this.span(4);
    if (letter === "u") {
      const braces = this.unicode ? /^u\{[0-9A-Fa-f]+\}/.exec(rest) : null;
      if (braces) return this.span(1 + braces[0].length);
      const pair = /^u(d[89ab][0-9a-f]{2})\\u(d[c-f][0-9a-f]{2})/i.exec(rest);
      if (pair && this.unicode) {
        const high = parseInt(pair[1], 16);
        const low = parseInt(pair[2], 16);
        this.at += 1 + pair[0].length;
        return this.char(
          hex((high - 0xd800) * 0x400 + (low - 0xdc00) + 0x10000, true),
        );
      }
      if (/^u[0-9A-Fa-f]{4}/.test(rest)) return this.span(6);
    }
    return this.span(2);
  }

  // A legacy octal escape (or a single digit), without the backslash.
  octalLength(rest: string): number {
    const first = rest[0];
    if (!OCTAL.test(first)) return 1;
    const most = first <= "3" ? 3 : 2;
    let length = 1;
    while (length < most && OCTAL.test(rest[length] ?? "")) length++;
    return length;
  }
}

// The compiled program: one instruction per entry.
const Op = {
  Char: 0,
  Assert: 1,
  Split: 2,
  Jump: 3,
  Save: 4,
  Clear: 5,
  RepeatInit: 6,
  RepeatLoop: 7,
  RepeatStart: 8,
  RepeatEnd: 9,
  Backref: 10,
  Look: 11,
  Match: 12,
} as const;

type Instruction =
  | { op: typeof Op.Char; test: CharTest; back: boolean }
  | { op: typeof Op.Assert; kind: "^" | "$" | "b" | "B" }
  | { op: typeof Op.Split; next: number; other: number }
  | { op: typeof Op.Jump; to: number }
  | { op: typeof Op.Save; slot: number }
  | { op: typeof Op.Clear; from: number; to: number }
  | { op: typeof Op.RepeatInit; repeat: number }
  | {
      op: typeof Op.RepeatLoop;
      repeat: number;
      min: number;
      max: number;
      greedy: boolean;
      body: number;
      exit: number;
    }
  | { op: typeof Op.RepeatStart; repeat: number }
  | { op: typeof Op.RepeatEnd; repeat: number; min: number; loop: number }
  | { op: typeof Op.Backref; groups: number[]; back: boolean }
  | {
      op: typeof Op.Look;
      program: Instruction[];
      behind: boolean;
      negate: boolean;
    }
  | { op: typeof Op.Match };

class Compiler {
  repeats = 0;

  program(node: Node, back: boolean): Instruction[] {
    const out: Instruction[] = [];
    this.emit(node, back, out);
    out.push({ op: Op.Match });
    return out;
  }

  emit(node: Node, back: boolean, out: Instruction[]): void {
    switch (node.t) {
      case "char":
        out.push({ op: Op.Char, test: node.test, back });
        return;
      case "assert":
        out.push({ op: Op.Assert, kind: node.kind });
        return;
      case "backref":
        out.push({ op: Op.Backref, groups: node.groups, back });
        return;
      case "seq": {
        const items = back ? [...node.items].reverse() : node.items;
        for (const item of items) this.emit(item, back, out);
        return;
      }
      case "alt": {
        const jumps: { op: typeof Op.Jump; to: number }[] = [];
        node.options.forEach((option, i) => {
          const last = i === node.options.length - 1;
          const split = { op: Op.Split, next: 0, other: 0 };
          if (!last) {
            out.push(split);
            split.next = out.length;
          }
          this.emit(option, back, out);
          if (!last) {
            const jump = { op: Op.Jump, to: 0 };
            jumps.push(jump);
            out.push(jump);
            split.other = out.length;
          }
        });
        for (const jump of jumps) jump.to = out.length;
        return;
      }
      case "group": {
        const [open, close] = [node.index * 2, node.index * 2 + 1];
        out.push({ op: Op.Save, slot: back ? close : open });
        this.emit(node.body, back, out);
        out.push({ op: Op.Save, slot: back ? open : close });
        return;
      }
      case "look":
        out.push({
          op: Op.Look,
          program: this.program(node.body, node.behind),
          behind: node.behind,
          negate: node.negate,
        });
        return;
      case "repeat": {
        if (node.max === 0) return;
        const repeat = this.repeats++;
        out.push({ op: Op.RepeatInit, repeat });
        const loop = out.length;
        const test = {
          op: Op.RepeatLoop,
          repeat,
          min: node.min,
          max: node.max,
          greedy: node.greedy,
          body: loop + 1,
          exit: 0,
        };
        out.push(test);
        out.push({ op: Op.RepeatStart, repeat });
        if (node.groupCount > 0) {
          out.push({
            op: Op.Clear,
            from: node.firstGroup * 2,
            to: (node.firstGroup + node.groupCount) * 2,
          });
        }
        this.emit(node.body, back, out);
        out.push({ op: Op.RepeatEnd, repeat, min: node.min, loop });
        test.exit = out.length;
        return;
      }
    }
  }
}

function nullable(node: Node): boolean {
  switch (node.t) {
    case "char":
      return false;
    case "seq":
      return node.items.every(nullable);
    case "alt":
      return node.options.some(nullable);
    case "group":
      return nullable(node.body);
    case "repeat":
      return node.min === 0 || nullable(node.body);
    default:
      return true;
  }
}

// The tests one of which the first character of any match passes, or null
// when a match may be empty or start with anything.
function firstTests(node: Node): CharTest[] | null {
  switch (node.t) {
    case "char":
      return [node.test];
    case "seq": {
      for (const item of node.items) {
        if (item.t === "assert" || item.t === "look") continue;
        return nullable(item) ? null : firstTests(item);
      }
      return null;
    }
    case "alt": {
      const tests: CharTest[] = [];
      for (const option of node.options) {
        const found = firstTests(option);
        if (!found) return null;
        tests.push(...found);
      }
      return tests;
    }
    case "group":
      return firstTests(node.body);
    case "repeat":
      return node.min > 0 ? firstTests(node.body) : null;
    default:
      return null;
  }
}

function hasBackref(node: Node): boolean {
  switch (node.t) {
    case "backref":
      return true;
    case "seq":
      return node.items.some(hasBackref);
    case "alt":
      return node.options.some(hasBackref);
    case "group":
    case "look":
    case "repeat":
      return hasBackref(node.body);
    default:
      return false;
  }
}

// One character test for a node that always matches exactly one character
// from a set, such as `a`, `[ab]` or `(a|b)`.
function oneChar(node: Node): CharTest | null {
  if (node.t === "char") return node.test;
  if (node.t === "group") return oneChar(node.body);
  if (node.t !== "alt") return null;
  const tests: CharTest[] = [];
  for (const option of node.options) {
    const test = oneChar(option);
    if (!test) return null;
    tests.push(test);
  }
  return (code) => tests.some((test) => test(code));
}

// A pattern whose first part is `X*` or `X+` for a one-character set X: a
// search that failed from a place needn't try again inside the run of X
// that follows it, since the rest was already tried at each of those.
// Groups in the way only move captures, which nothing can read without a
// back-reference.
function leadingRun(node: Node): CharTest | null {
  if (node.t === "seq") return node.items[0] ? leadingRun(node.items[0]) : null;
  if (node.t === "group") return leadingRun(node.body);
  if (node.t !== "repeat" || node.max !== Infinity || node.min > 1) {
    return null;
  }
  return oneChar(node.body);
}

export type RegexMatch = { index: number; end: number; slots: number[] };

export class Regex {
  readonly program: Instruction[];
  readonly slots: number;
  readonly repeats: number;
  readonly unicode: boolean;
  readonly ignoreCase: boolean;
  readonly flags: string;
  readonly names: Map<string, number[]>;
  readonly groupCount: number;
  private readonly word: CharTest;
  private readonly first: CharTest[] | null;
  private readonly lead: CharTest | null;

  constructor(source: string, flags: string) {
    this.flags = flags.replace(/[gy]/g, "");
    this.unicode = flags.includes("u");
    this.ignoreCase = flags.includes("i");
    const parser = new Parser(source, this.flags);
    const tree = parser.parse();
    const compiler = new Compiler();
    this.program = compiler.program(
      { t: "group", index: 0, body: tree },
      false,
    );
    this.groupCount = parser.groups;
    this.slots = (parser.groups + 1) * 2;
    this.repeats = compiler.repeats;
    this.names = parser.names;
    this.word = tester("\\w", this.flags);
    this.first = firstTests(tree);
    this.lead = hasBackref(tree) ? null : leadingRun(tree);
  }

  // The match starting exactly at `start`, if any.
  matchAt(text: string, start: number, budget: Budget): RegexMatch | null {
    const slots: number[] = new Array(this.slots).fill(-1);
    const end = this.run(this.program, text, start, slots, budget);
    return end === -1 ? null : { index: slots[0], end: slots[1], slots };
  }

  // The earliest match at or after `from`.
  search(text: string, from: number, budget: Budget): RegexMatch | null {
    const first = this.first;
    for (let start = from; start <= text.length;) {
      const code = this.charAt(text, start, false);
      if (!first || (code !== -1 && first.some((test) => test(code)))) {
        const found = this.matchAt(text, start, budget);
        if (found) return found;
        if (this.lead) {
          for (let c = code; c !== -1 && this.lead(c);) {
            start += c > 0xffff ? 2 : 1;
            c = this.charAt(text, start, false);
          }
        }
      }
      if (start >= text.length) break;
      start += this.charAt(text, start, false) > 0xffff ? 2 : 1;
    }
    return null;
  }

  private charAt(text: string, pos: number, back: boolean): number {
    if (back) {
      if (pos <= 0) return -1;
      const low = text.charCodeAt(pos - 1);
      if (this.unicode && low >= 0xdc00 && low <= 0xdfff && pos >= 2) {
        const high = text.charCodeAt(pos - 2);
        if (high >= 0xd800 && high <= 0xdbff) {
          return (high - 0xd800) * 0x400 + (low - 0xdc00) + 0x10000;
        }
      }
      return low;
    }
    if (pos >= text.length) return -1;
    return this.unicode ? text.codePointAt(pos)! : text.charCodeAt(pos);
  }

  private isWord(text: string, pos: number, back: boolean): boolean {
    const code = this.charAt(text, pos, back);
    return code !== -1 && this.word(code);
  }

  private same(a: number, b: number): boolean {
    if (a === b) return true;
    return this.ignoreCase && tester(hex(a, this.unicode), this.flags)(b);
  }

  // Runs a program at `pos`; returns the end position, or -1. `slots`
  // holds the captures and is left as the match set them.
  private run(
    program: Instruction[],
    text: string,
    start: number,
    slots: number[],
    budget: Budget,
  ): number {
    const counts = new Array<number>(this.repeats).fill(0);
    const starts = new Array<number>(this.repeats).fill(-1);
    // Undo log: which array, which index, the old value.
    const undoWhere: number[][] = [];
    const undoIndex: number[] = [];
    const undoValue: number[] = [];
    const stackPc: number[] = [];
    const stackPos: number[] = [];
    const stackUndo: number[] = [];

    const set = (where: number[], index: number, value: number) => {
      undoWhere.push(where);
      undoIndex.push(index);
      undoValue.push(where[index]);
      where[index] = value;
    };

    let pc = 0;
    let pos = start;
    for (;;) {
      if (--budget.steps < 0) throw new PatternTooSlow();
      const ins = program[pc];
      let ok = true;
      switch (ins.op) {
        case Op.Char: {
          const code = this.charAt(text, pos, ins.back);
          if (code === -1 || !ins.test(code)) ok = false;
          else pos += (ins.back ? -1 : 1) * (code > 0xffff ? 2 : 1);
          pc++;
          break;
        }
        case Op.Assert: {
          if (ins.kind === "^") ok = pos === 0;
          else if (ins.kind === "$") ok = pos === text.length;
          else {
            const edge =
              this.isWord(text, pos, true) !== this.isWord(text, pos, false);
            ok = ins.kind === "b" ? edge : !edge;
          }
          pc++;
          break;
        }
        case Op.Split:
          stackPc.push(ins.other);
          stackPos.push(pos);
          stackUndo.push(undoIndex.length);
          pc = ins.next;
          break;
        case Op.Jump:
          pc = ins.to;
          break;
        case Op.Save:
          set(slots, ins.slot, pos);
          pc++;
          break;
        case Op.Clear:
          for (let slot = ins.from; slot < ins.to; slot++) {
            if (slots[slot] !== -1) set(slots, slot, -1);
          }
          pc++;
          break;
        case Op.RepeatInit:
          set(counts, ins.repeat, 0);
          pc++;
          break;
        case Op.RepeatLoop: {
          const count = counts[ins.repeat];
          if (count < ins.min) pc = ins.body;
          else if (count >= ins.max) pc = ins.exit;
          else {
            stackPc.push(ins.greedy ? ins.exit : ins.body);
            stackPos.push(pos);
            stackUndo.push(undoIndex.length);
            pc = ins.greedy ? ins.body : ins.exit;
          }
          break;
        }
        case Op.RepeatStart:
          set(starts, ins.repeat, pos);
          pc++;
          break;
        case Op.RepeatEnd: {
          const count = counts[ins.repeat];
          if (count >= ins.min && pos === starts[ins.repeat]) ok = false;
          else {
            set(counts, ins.repeat, count + 1);
            pc = ins.loop;
          }
          break;
        }
        case Op.Backref: {
          const group = ins.groups.find(
            (g) => slots[g * 2] !== -1 && slots[g * 2 + 1] !== -1,
          );
          if (group !== undefined) {
            const from = slots[group * 2];
            const to = slots[group * 2 + 1];
            const length = to - from;
            if (ins.back ? pos - length < 0 : pos + length > text.length) {
              ok = false;
            } else {
              const at = ins.back ? pos - length : pos;
              for (let i = 0; i < length && ok;) {
                budget.steps--;
                const a = this.charAt(text, from + i, false);
                const b = this.charAt(text, at + i, false);
                ok = this.same(a, b);
                i += a > 0xffff ? 2 : 1;
              }
              if (ok) pos = ins.back ? at : pos + length;
            }
          }
          pc++;
          break;
        }
        case Op.Look: {
          const inner = [...slots];
          const end = this.run(ins.program, text, pos, inner, budget);
          if ((end === -1) === ins.negate) {
            if (!ins.negate) {
              inner.forEach((value, slot) => {
                if (slots[slot] !== value) set(slots, slot, value);
              });
            }
          } else ok = false;
          pc++;
          break;
        }
        case Op.Match:
          return pos;
      }
      if (ok) continue;
      if (stackPc.length === 0) return -1;
      pc = stackPc.pop()!;
      pos = stackPos.pop()!;
      const undo = stackUndo.pop()!;
      while (undoIndex.length > undo) {
        undoWhere.pop()![undoIndex.pop()!] = undoValue.pop()!;
      }
    }
  }
}
