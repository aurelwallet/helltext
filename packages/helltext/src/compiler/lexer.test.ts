import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { lex, LineError } from "./lexer";

function error(text: string): { column: number; message: string } {
  try {
    lex(text);
  } catch (e) {
    if (e instanceof LineError) return { column: e.column, message: e.message };
    throw e;
  }
  throw new Error(`no error for ${text}`);
}

describe("lex (7)", () => {
  it("reads words, numbers, strings, patterns and symbols", () => {
    expect(lex('capture a = money(currency "KES") | /x\\/y/i')).toEqual([
      { kind: "word", text: "capture", col: 1 },
      { kind: "word", text: "a", col: 9 },
      { kind: "symbol", text: "=", col: 11 },
      { kind: "word", text: "money", col: 13 },
      { kind: "symbol", text: "(", col: 18 },
      { kind: "word", text: "currency", col: 19 },
      { kind: "string", value: "KES", col: 28 },
      { kind: "symbol", text: ")", col: 33 },
      { kind: "symbol", text: "|", col: 35 },
      { kind: "pattern", source: "x\\/y", flags: "i", col: 37 },
    ]);
  });

  it("tells numbers, ranges and words apart", () => {
    const kinds = (text: string) =>
      lex(text).map((t) => (t.kind === "symbol" ? t.text : t.kind));
    expect(kinds("1..6")).toEqual(["number", "..", "number"]);
    expect(kinds("0.5")).toEqual(["number"]);
    expect(kinds("12h 24h")).toEqual(["word", "word"]);
    expect(kinds("day-first")).toEqual(["word"]);
    expect(kinds("cost-1")).toEqual(["word", "-", "number"]);
    expect(kinds("cost - 1")).toEqual(["word", "-", "number"]);
    expect(lex("0.5")[0]).toMatchObject({ value: 0.5 });
  });

  it("reads two-character symbols whole", () => {
    expect(lex("a != b <= c >= d").map((t) => t.col)).toEqual([
      1, 3, 6, 8, 11, 13, 16,
    ]);
  });

  it("drops comments, but not # in strings and patterns", () => {
    expect(lex('expect "#1" # a comment')).toHaveLength(2);
    expect(lex("expect /#\\d+/ # a comment")).toHaveLength(2);
    expect(lex("# only a comment")).toEqual([]);
  });

  it('allows only \\" and \\\\ in strings', () => {
    expect(lex('"say \\"hi\\" \\\\ bye"')[0]).toMatchObject({
      value: 'say "hi" \\ bye',
    });
    expect(error('"a\\n"')).toEqual({
      column: 3,
      message:
        'unknown escape "\\n" in a string: only \\" and \\\\ are allowed',
    });
    expect(error('x "abc')).toEqual({
      column: 3,
      message: "unterminated string",
    });
    expect(error('"abc\\')).toMatchObject({ message: "unterminated string" });
  });

  it("ends a pattern at the first / outside a class", () => {
    expect(lex("/[/]a/ x")[0]).toMatchObject({ source: "[/]a" });
    expect(lex("/a\\/b/ x")[0]).toMatchObject({ source: "a\\/b" });
    expect(lex("/[\\]/]/")[0]).toMatchObject({ source: "[\\]/]" });
  });

  it("checks pattern flags", () => {
    expect(lex("/a/isu")[0]).toMatchObject({ flags: "isu" });
    expect(error("/a/g")).toEqual({
      column: 4,
      message: 'unknown pattern flag "g": use i, s or u',
    });
    expect(error("/a/ii")).toEqual({
      column: 5,
      message: 'pattern flag "i" is repeated',
    });
    expect(error("expect /abc")).toEqual({
      column: 8,
      message: "unterminated pattern",
    });
    expect(error("expect //")).toEqual({ column: 8, message: "empty pattern" });
  });

  it("refuses unknown characters", () => {
    expect(error("let a = b ; c")).toEqual({
      column: 11,
      message: 'unexpected character ";"',
    });
    expect(error("a 😀")).toEqual({
      column: 3,
      message: 'unexpected character "😀"',
    });
  });

  it("reads any string back exactly", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme" }), (value) => {
        const written = `"${value.replace(/[\\"]/g, "\\$&")}"`;
        expect(lex(written)).toEqual([{ kind: "string", value, col: 1 }]);
      }),
    );
  });

  it("either reads a line or reports a column on it", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary-ascii" }), (text) => {
        try {
          for (const token of lex(text)) {
            expect(token.col).toBeGreaterThanOrEqual(1);
            expect(token.col).toBeLessThanOrEqual(text.length);
          }
        } catch (e) {
          expect(e).toBeInstanceOf(LineError);
          expect((e as LineError).column).toBeGreaterThanOrEqual(1);
          expect((e as LineError).column).toBeLessThanOrEqual(text.length + 1);
        }
      }),
    );
  });
});
