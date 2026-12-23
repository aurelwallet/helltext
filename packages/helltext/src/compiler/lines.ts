import { lex, LineError, type Token } from "./lexer";

// SPEC.md section 7: lines into a tree by indentation, two spaces a level.

export type CompileError = { line: number; column: number; message: string };

export type Line = {
  line: number;
  tokens: Token[];
  // The column just past the line's text, for errors at its end.
  end: number;
  children: Line[];
  // Couldn't be read; its error is already reported.
  broken: boolean;
};

export function readLines(source: string, errors: CompileError[]): Line[] {
  const roots: Line[] = [];
  const stack: Line[] = [];
  const texts = source.replace(/^﻿/, "").split(/\r\n|\n|\r/);

  texts.forEach((text, index) => {
    const line = index + 1;
    const indent = /^[ \t]*/.exec(text)![0];
    let tokens: Token[];
    let broken = false;
    try {
      tokens = lex(text);
    } catch (error) {
      if (!(error instanceof LineError)) throw error;
      errors.push({ line, column: error.column, message: error.message });
      tokens = [];
      broken = true;
    }
    if (tokens.length === 0 && !broken) return;

    const tab = indent.indexOf("\t");
    if (tab !== -1) {
      errors.push({
        line,
        column: tab + 1,
        message: "tabs aren't allowed: indent with two spaces",
      });
      broken = true;
    } else if (indent.length % 2 !== 0) {
      errors.push({
        line,
        column: 1,
        message: "indent by two spaces a level",
      });
      broken = true;
    }

    let level = Math.floor(indent.replace(/\t/g, "  ").length / 2);
    if (level > stack.length) {
      if (!broken) {
        errors.push({
          line,
          column: 1,
          message:
            stack.length === 0
              ? "this line shouldn't be indented"
              : "indented too far: one level (two spaces) more than the line above",
        });
      }
      broken = true;
      level = stack.length;
    }

    const node: Line = {
      line,
      tokens,
      end: text.length + 1,
      children: [],
      broken,
    };
    stack.length = level;
    (level === 0 ? roots : stack[level - 1].children).push(node);
    stack.push(node);
  });

  return roots;
}
