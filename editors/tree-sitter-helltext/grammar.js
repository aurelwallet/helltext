/**
 * @file HellText, the language Aurel's plugins read messages with.
 * @license MIT
 */

// Line by line, like the compiler's lexer (packages/helltext/src/compiler/
// lexer.ts). Blocks come from indentation, which editors handle with their
// own indent rules, so a half-written line never breaks the lines around it.
module.exports = grammar({
  name: "helltext",

  extras: ($) => [/[ \t]/, $.comment],

  word: ($) => $.word,

  rules: {
    source_file: ($) =>
      seq(optional($.line), repeat(seq($._newline, optional($.line)))),

    _newline: (_) => /\r?\n/,

    line: ($) => repeat1($._item),

    _item: ($) =>
      choice(
        $.word,
        $.number,
        $.string,
        $.pattern,
        $.call,
        $.group,
        $.list,
        $.operator,
        ",",
        ".",
        "..",
      ),

    call: ($) =>
      prec(
        1,
        seq(
          field("name", $.word),
          token.immediate("("),
          repeat(field("argument", $._item)),
          ")",
        ),
      ),

    group: ($) => seq("(", repeat($._item), ")"),

    list: ($) => seq("[", repeat($._item), "]"),

    operator: (_) =>
      choice("!=", "<=", ">=", "=", "<", ">", "+", "-", "*", "|", "~"),

    word: (_) => /[A-Za-z0-9_]+(-[A-Za-z][A-Za-z0-9_]*)*/,

    number: (_) => token(prec(1, /\d+(\.\d+)?/)),

    string: ($) =>
      seq('"', repeat(choice($.escape, /[^"\\\n]+/)), token.immediate('"')),

    escape: (_) => token.immediate(/\\["\\]/),

    pattern: (_) => token(/\/(\\.|\[(\\.|[^\]\\\n])*\]|[^/\\\n\[])+\/[isu]*/),

    comment: (_) => token(seq("#", /.*/)),
  },
});
