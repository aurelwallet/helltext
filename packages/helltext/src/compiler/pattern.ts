import { LIMITS } from "../limits";
import { codePointLength } from "../message";

// SPEC.md section 12.9: checks a pattern compiles, and refuses the shapes
// that can make a regular expression run for a very long time.

// Sorted, non-overlapping ranges of code points.
type CharSet = [number, number][];

type Node =
  | { kind: "chars"; set: CharSet }
  // Matches no characters: ^, $, \b, \B.
  | { kind: "assertion" }
  // A back-reference: may match anything, or nothing.
  | { kind: "backref" }
  | {
      kind: "group";
      options: Node[][];
      name: string | null;
      look: boolean;
      start: number;
      end: number;
    }
  | {
      kind: "repeat";
      node: Node;
      min: number;
      max: number;
      start: number;
      end: number;
    };

export type PatternCheck =
  { ok: true; groups: string[] } | { ok: false; message: string };

const MAX = 0x10ffff;
const ALL: CharSet = [[0, MAX]];

function normaliseSet(set: CharSet): CharSet {
  const sorted = [...set].sort((a, b) => a[0] - b[0]);
  const out: CharSet = [];
  for (const [lo, hi] of sorted) {
    const last = out[out.length - 1];
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

function complement(set: CharSet): CharSet {
  const out: CharSet = [];
  let next = 0;
  for (const [lo, hi] of normaliseSet(set)) {
    if (lo > next) out.push([next, lo - 1]);
    next = hi + 1;
  }
  if (next <= MAX) out.push([next, MAX]);
  return out;
}

function intersects(a: CharSet, b: CharSet): boolean {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i][1] < b[j][0]) i++;
    else if (b[j][1] < a[i][0]) j++;
    else return true;
  }
  return false;
}

// Whether every character in a is in b.
function within(a: CharSet, b: CharSet): boolean {
  return a.every(([lo, hi]) => b.some(([blo, bhi]) => blo <= lo && hi <= bhi));
}

const char = (code: number): CharSet => [[code, code]];

const DIGIT: CharSet = [[0x30, 0x39]];
const WORD_CHARS: CharSet = [
  [0x30, 0x39],
  [0x41, 0x5a],
  [0x5f, 0x5f],
  [0x61, 0x7a],
];
// With i and u, \w also matches ſ and the Kelvin sign.
const WORD_CHARS_IU: CharSet = normaliseSet([
  ...WORD_CHARS,
  [0x17f, 0x17f],
  [0x212a, 0x212a],
]);
const SPACE_CHARS: CharSet = normaliseSet([
  [0x09, 0x0d],
  [0x20, 0x20],
  [0xa0, 0xa0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x2028, 0x2029],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
  [0xfeff, 0xfeff],
]);
const LINE_BREAKS: CharSet = [
  [0x0a, 0x0a],
  [0x0d, 0x0d],
  [0x2028, 0x2029],
];

const propertyCache = new Map<string, CharSet>();
const SURROGATES: [number, number] = [0xd800, 0xdfff];
// The planes with characters other than private use. The rest are each
// one kind of character but for their last two, so a test of one stands
// for the plane.
const ASSIGNED_PLANES = [0, 1, 2, 3, 14];

const planeTexts = new Map<number, string>();

// A plane's characters in order, from code point `plane * 0x10000`, with
// the surrogates left out of plane 0.
function planeText(plane: number): string {
  const cached = planeTexts.get(plane);
  if (cached) return cached;
  const units = new Uint16Array(plane === 0 ? 0x10000 - 0x800 : 0x20000);
  for (let i = 0, code = plane * 0x10000; i < units.length; code++) {
    if (plane === 0) {
      if (code < 0xd800 || code > 0xdfff) units[i++] = code;
      continue;
    }
    const offset = code - 0x10000;
    units[i++] = 0xd800 + (offset >> 10);
    units[i++] = 0xdc00 + (offset & 0x3ff);
  }
  let text = "";
  for (let i = 0; i < units.length; i += 8192) {
    const chunk = units.subarray(i, i + 8192) as unknown as number[];
    text += String.fromCharCode.apply(null, chunk);
  }
  planeTexts.set(plane, text);
  return text;
}

// A Unicode property's characters, found with one search for runs of
// them per plane rather than a test of each of 1.1 million.
function propertySet(escape: string): CharSet {
  const cached = propertyCache.get(escape);
  if (cached) return cached;
  const set: CharSet = [];
  const re = new RegExp(`(?:${escape})+`, "gu");
  const one = (code: number) => {
    re.lastIndex = 0;
    return re.test(String.fromCodePoint(code));
  };
  if (one(0xd800) || one(0xdc00)) set.push(SURROGATES);
  for (let plane = 0; plane <= 16; plane++) {
    const base = plane * 0x10000;
    if (!ASSIGNED_PLANES.includes(plane)) {
      if (one(base + 0x1000)) set.push([base, base + 0xfffd]);
      if (one(base + 0xfffe)) set.push([base + 0xfffe, base + 0xffff]);
      continue;
    }
    const width = plane === 0 ? 1 : 2;
    const point = (i: number) =>
      plane === 0 && i >= 0xd800 ? i + 0x800 : base + i / width;
    re.lastIndex = 0;
    for (const run of planeText(plane).matchAll(re)) {
      const from = point(run.index);
      const to = point(run.index + run[0].length - width);
      if (from < 0xd800 && to > 0xdfff) set.push([from, 0xd7ff], [0xe000, to]);
      else set.push([from, to]);
    }
  }
  const normalised = normaliseSet(set);
  propertyCache.set(escape, normalised);
  return normalised;
}

// Every case form of the characters, for the i flag.
function withCases(set: CharSet): CharSet {
  const extra: CharSet = [];
  for (const [lo, hi] of set) {
    if (hi - lo > 5_000) continue;
    for (let code = lo; code <= hi; code++) {
      const text = String.fromCodePoint(code);
      for (const other of [text.toLowerCase(), text.toUpperCase()]) {
        const point = other.codePointAt(0)!;
        if (String.fromCodePoint(point) === other) extra.push([point, point]);
      }
    }
  }
  return normaliseSet([...set, ...extra]);
}

class Parser {
  at = 0;
  refused: string | null = null;
  // Escapes in a class that name no character, so its complement must be
  // widened again.
  rough: CharSet = [];
  readonly unicode: boolean;
  readonly ignoreCase: boolean;
  readonly dotAll: boolean;

  constructor(
    readonly source: string,
    flags: string,
  ) {
    this.unicode = flags.includes("u");
    this.ignoreCase = flags.includes("i");
    this.dotAll = flags.includes("s");
  }

  peek(offset = 0): string {
    return this.source[this.at + offset] ?? "";
  }

  // The next character, whole in Unicode mode.
  take(): number {
    const code = this.unicode
      ? this.source.codePointAt(this.at)!
      : this.source.charCodeAt(this.at);
    this.at += code > 0xffff ? 2 : 1;
    return code;
  }

  chars(set: CharSet): Node {
    return {
      kind: "chars",
      set: this.ignoreCase ? withCases(normaliseSet(set)) : normaliseSet(set),
    };
  }

  options(): Node[][] {
    const options: Node[][] = [this.sequence()];
    while (this.peek() === "|") {
      this.at++;
      options.push(this.sequence());
    }
    return options;
  }

  sequence(): Node[] {
    const nodes: Node[] = [];
    while (this.at < this.source.length && !"|)".includes(this.peek())) {
      nodes.push(this.term());
    }
    return nodes;
  }

  term(): Node {
    const start = this.at;
    const node = this.atom();
    const bounds = this.quantifier();
    if (!bounds) return node;
    if (this.peek() === "?") this.at++;
    return { kind: "repeat", node, ...bounds, start, end: this.at };
  }

  quantifier(): { min: number; max: number } | null {
    const next = this.peek();
    if (next === "*") return this.step(1, { min: 0, max: Infinity });
    if (next === "+") return this.step(1, { min: 1, max: Infinity });
    if (next === "?") return this.step(1, { min: 0, max: 1 });
    const braces = /^\{(\d+)(,(\d*))?\}/.exec(this.source.slice(this.at));
    if (!braces) return null;
    const min = Number(braces[1]);
    const max =
      braces[2] === undefined
        ? min
        : braces[3] === ""
          ? Infinity
          : Number(braces[3]);
    return this.step(braces[0].length, { min, max });
  }

  step<T>(length: number, value: T): T {
    this.at += length;
    return value;
  }

  atom(): Node {
    const next = this.peek();
    if (next === "(") return this.group();
    if (next === "[") return this.charClass();
    if (next === ".") {
      this.at++;
      return this.chars(this.dotAll ? ALL : complement(LINE_BREAKS));
    }
    if (next === "^" || next === "$") {
      this.at++;
      return { kind: "assertion" };
    }
    if (next === "\\") return this.escape();
    return this.chars(char(this.take()));
  }

  group(): Node {
    const start = this.at;
    this.at++;
    let name: string | null = null;
    let look = false;
    const rest = this.source.slice(this.at);
    if (rest.startsWith("?:")) this.at += 2;
    else if (rest.startsWith("?=") || rest.startsWith("?!")) {
      this.at += 2;
      look = true;
    } else if (rest.startsWith("?<=") || rest.startsWith("?<!")) {
      this.at += 3;
      look = true;
    } else if (rest.startsWith("?<")) {
      const end = this.source.indexOf(">", this.at);
      name = this.source.slice(this.at + 2, end);
      this.at = end + 1;
    } else if (rest.startsWith("?")) {
      const end = this.source.indexOf(":", this.at);
      this.refused ??= `flags inside a pattern at \`${this.source.slice(this.at - 1, end + 1)}\``;
      this.at = end + 1;
    }
    const options = this.options();
    this.at++;
    return { kind: "group", options, name, look, start, end: this.at };
  }

  charClass(): Node {
    this.at++;
    const negate = this.peek() === "^";
    if (negate) this.at++;
    this.rough = [];
    const set: CharSet = [];
    while (this.at < this.source.length && this.peek() !== "]") {
      const from = this.classItem();
      if (
        from.length === 1 &&
        from[0][0] === from[0][1] &&
        this.peek() === "-" &&
        this.peek(1) !== "]" &&
        this.peek(1) !== ""
      ) {
        this.at++;
        const to = this.classItem();
        if (to.length === 1 && to[0][0] === to[0][1]) {
          set.push([from[0][0], to[0][0]]);
          continue;
        }
        set.push(...from, char(0x2d)[0], ...to);
        continue;
      }
      set.push(...from);
    }
    this.at++;
    const chars = this.chars(set);
    if (!negate || chars.kind !== "chars") return chars;
    return {
      kind: "chars",
      set: normaliseSet([...complement(chars.set), ...this.rough]),
    };
  }

  classItem(): CharSet {
    if (this.peek() !== "\\") return char(this.take());
    if (this.peek(1) === "b") {
      this.at += 2;
      return char(0x08);
    }
    const node = this.escape();
    if (node.kind !== "chars") {
      this.rough.push(...ALL);
      return ALL;
    }
    return node.set;
  }

  escape(): Node {
    this.at++;
    const letter = this.peek();
    const set = (s: CharSet) => {
      this.at++;
      return this.chars(s);
    };
    const words = this.unicode && this.ignoreCase ? WORD_CHARS_IU : WORD_CHARS;
    switch (letter) {
      case "b":
      case "B":
        this.at++;
        return { kind: "assertion" };
      case "d":
        return set(DIGIT);
      case "D":
        return set(complement(DIGIT));
      case "w":
        return set(words);
      case "W":
        return set(complement(words));
      case "s":
        return set(SPACE_CHARS);
      case "S":
        return set(complement(SPACE_CHARS));
      case "t":
        return set(char(0x09));
      case "n":
        return set(char(0x0a));
      case "v":
        return set(char(0x0b));
      case "f":
        return set(char(0x0c));
      case "r":
        return set(char(0x0d));
    }
    if ((letter === "p" || letter === "P") && this.unicode) {
      const end = this.source.indexOf("}", this.at);
      const escape = `\\${this.source.slice(this.at, end + 1)}`;
      this.at = end + 1;
      return this.chars(propertySet(escape));
    }
    if (letter === "k" && this.peek(1) === "<") {
      this.at = this.source.indexOf(">", this.at) + 1;
      return { kind: "backref" };
    }
    if (/[1-9]/.test(letter)) {
      while (/\d/.test(this.peek())) this.at++;
      return { kind: "backref" };
    }
    if (letter === "0") return set(char(0));
    if (letter === "c" && /[A-Za-z]/.test(this.peek(1))) {
      const code = this.source.charCodeAt(this.at + 1) % 32;
      this.at++;
      return set(char(code));
    }
    const hex =
      /^x([0-9A-Fa-f]{2})/.exec(this.source.slice(this.at)) ??
      /^u([0-9A-Fa-f]{4})/.exec(this.source.slice(this.at)) ??
      (this.unicode
        ? /^u\{([0-9A-Fa-f]+)\}/.exec(this.source.slice(this.at))
        : null);
    if (hex) {
      this.at += hex[0].length;
      return this.chars(char(parseInt(hex[1], 16)));
    }
    return this.chars(char(this.take()));
  }
}

function nullable(nodes: Node[]): boolean {
  return nodes.every(nodeNullable);
}

function nodeNullable(node: Node): boolean {
  switch (node.kind) {
    case "chars":
      return false;
    case "assertion":
    case "backref":
      return true;
    case "group":
      return node.look || node.options.some(nullable);
    case "repeat":
      return node.min === 0 || nodeNullable(node.node);
  }
}

// The characters a sequence can start with.
function first(nodes: Node[]): CharSet {
  const set: CharSet = [];
  for (const node of nodes) {
    set.push(...nodeFirst(node));
    if (!nodeNullable(node)) break;
  }
  return normaliseSet(set);
}

function nodeFirst(node: Node): CharSet {
  switch (node.kind) {
    case "chars":
      return node.set;
    case "assertion":
      return [];
    case "backref":
      return ALL;
    case "group":
      return node.look ? [] : node.options.flatMap(first);
    case "repeat":
      return nodeFirst(node.node);
  }
}

function children(node: Node): Node[] {
  if (node.kind === "group") return node.options.flat();
  if (node.kind === "repeat") return [node.node];
  return [];
}

function unbounded(node: Node): boolean {
  return node.kind === "repeat" && node.max === Infinity;
}

function containsUnbounded(node: Node): boolean {
  return children(node).some((c) => unbounded(c) || containsUnbounded(c));
}

// The alternatives directly under a repeat, through groups that only wrap.
function alternatives(node: Node): Node[][] {
  if (node.kind !== "group" || node.look) return [];
  if (node.options.length === 1 && node.options[0].length === 1) {
    return alternatives(node.options[0][0]);
  }
  return node.options;
}

function overlapping(options: Node[][]): boolean {
  for (let i = 0; i < options.length; i++) {
    for (let j = i + 1; j < options.length; j++) {
      const [a, b] = [options[i], options[j]];
      if (nullable(a) && nullable(b)) return true;
      if (intersects(first(a), first(b))) return true;
    }
  }
  return false;
}

// Every character a node can match.
function nodeChars(node: Node): CharSet {
  switch (node.kind) {
    case "chars":
      return node.set;
    case "assertion":
      return [];
    case "backref":
      return ALL;
    case "group":
      return node.look
        ? []
        : normaliseSet(node.options.flat().flatMap(nodeChars));
    case "repeat":
      return nodeChars(node.node);
  }
}

// A sequence with groups that only wrap opened up, so repeats inside
// capture groups sit next to what's around them.
function opened(nodes: Node[]): Node[] {
  return nodes.flatMap((node) =>
    node.kind === "group" && !node.look && node.options.length === 1
      ? opened(node.options[0])
      : [node],
  );
}

function hasUnbounded(node: Node): boolean {
  return unbounded(node) || containsUnbounded(node);
}

// The characters of an unbounded repeat that can end the node, so it can
// run on into what follows: `.*` in `(?:.*|z)`, but not `a+` in `(?:a+b)`.
function trailing(node: Node): CharSet | null {
  if (node.kind === "repeat") {
    return unbounded(node) ? nodeChars(node.node) : null;
  }
  if (node.kind !== "group" || node.look) return null;
  const sets: CharSet = [];
  for (const option of node.options) {
    const sequence = opened(option);
    for (let i = sequence.length - 1; i >= 0; i--) {
      const set = trailing(sequence[i]);
      const after = sequence.slice(i + 1);
      if (
        set &&
        after.every((n) => nodeNullable(n) || within(nodeChars(n), set))
      ) {
        sets.push(...set);
        break;
      }
      if (!nodeNullable(sequence[i])) break;
    }
  }
  return sets.length > 0 ? normaliseSet(sets) : null;
}

// Two unbounded repeats that can share the text between them (`.*.*`,
// `\d+,?\d*`, `.*x.*x`): each way to split it is tried, which on a long
// message takes seconds, or for ever with more of them. Something must
// stand between them that the first can't match and can't be left out.
function sharedRepeats(nodes: Node[], source: string): string | null {
  const sequence = opened(nodes);
  for (let i = 0; i < sequence.length; i++) {
    const node = sequence[i];
    const set = trailing(node);
    if (!set) continue;
    for (const next of sequence.slice(i + 1)) {
      const chars = nodeChars(next);
      if (hasUnbounded(next) && intersects(chars, set)) {
        const { start, end } = node as { start: number; end: number };
        const to = "end" in next ? next.end : end;
        return `unbounded quantifiers that can match the same text at \`${source.slice(start, to)}\``;
      }
      if (!within(chars, set) && !nodeNullable(next)) break;
    }
  }
  return null;
}

// Each alternative is its own sequence.
function findShared(options: Node[][], source: string): string | null {
  for (const sequence of options) {
    const shared = sharedRepeats(sequence, source);
    if (shared) return shared;
    for (const node of sequence) {
      const inner =
        node.kind === "group"
          ? findShared(node.options, source)
          : node.kind === "repeat"
            ? findShared([[node.node]], source)
            : null;
      if (inner) return inner;
    }
  }
  return null;
}

// A repeat with a choice of how many times it runs.
function varies(node: Node): boolean {
  return node.kind === "repeat" && node.min < node.max;
}

function containsVarying(node: Node): boolean {
  return children(node).some((c) => varies(c) || containsVarying(c));
}

function findUnsafe(nodes: Node[], source: string): string | null {
  for (const node of nodes) {
    if (node.kind === "repeat" && node.max > 1) {
      const part = source.slice(node.start, node.end);
      if (unbounded(node) && containsUnbounded(node.node)) {
        return `nested unbounded quantifier at \`${part}\``;
      }
      if (overlapping(alternatives(node.node))) {
        return `overlapping alternatives at \`${part}\``;
      }
      if (containsVarying(node.node)) {
        return `nested quantifier at \`${part}\``;
      }
    }
    const inner = findUnsafe(children(node), source);
    if (inner) return inner;
  }
  return null;
}

function groupNames(nodes: Node[]): string[] {
  return nodes.flatMap((node) => [
    ...(node.kind === "group" && node.name !== null ? [node.name] : []),
    ...groupNames(children(node)),
  ]);
}

export function checkPattern(source: string, flags: string): PatternCheck {
  if (codePointLength(source) > LIMITS.patternLength) {
    return {
      ok: false,
      message: `pattern is longer than ${LIMITS.patternLength.toLocaleString("en")} characters`,
    };
  }
  try {
    new RegExp(source, flags);
  } catch (error) {
    const reason = (error as Error).message.replace(/^.*: /, "");
    return { ok: false, message: `invalid pattern: ${reason}` };
  }
  const parser = new Parser(source, flags);
  const options = parser.options();
  if (parser.refused) return { ok: false, message: parser.refused };
  const nodes = options.flat();
  const unsafe = findUnsafe(nodes, source) ?? findShared(options, source);
  if (unsafe) return { ok: false, message: unsafe };
  return { ok: true, groups: groupNames(nodes) };
}
