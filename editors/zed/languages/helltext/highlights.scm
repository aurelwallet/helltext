(comment) @comment

(string) @string

(escape) @string.escape

(pattern) @string.regex

(number) @number

(operator) @operator

["(" ")" "[" "]"] @punctuation.bracket

["," "." ".."] @punctuation.delimiter

((word) @boolean
  (#any-of? @boolean "true" "false"))

((word) @constant.builtin
  (#eq? @constant.builtin "none"))

((word) @keyword
  (#any-of? @keyword "language" "defaults" "define" "recipe" "when" "status" "use" "expect" "find" "capture" "skip" "optional" "either" "or" "check" "let" "output" "text" "until" "within" "and" "not" "if" "in" "contains" "starts" "with" "matches" "message" "stacks" "on" "base" "supported" "coming"))

(call
  name: (word) @function)

(line
  .
  (word) @_step
  (call
    argument: (word) @function)
  (#any-of? @_step "capture" "expect" "find" "skip")
  (#not-any-of? @function "language" "defaults" "define" "recipe" "when" "status" "use" "expect" "find" "capture" "skip" "optional" "either" "or" "check" "let" "output" "text" "until" "within" "and" "not" "if" "in" "contains" "starts" "with" "matches" "message" "stacks" "on" "base" "supported" "coming"))

(line
  .
  (word) @_step
  (call
    argument: (word) @function)
  (#any-of? @_step "capture" "expect" "find" "skip")
  (#not-any-of? @function "language" "defaults" "define" "recipe" "when" "status" "use" "expect" "find" "capture" "skip" "optional" "either" "or" "check" "let" "output" "text" "until" "within" "and" "not" "if" "in" "contains" "starts" "with" "matches" "message" "stacks" "on" "base" "supported" "coming"))

(line
  .
  (word) @_keyword
  .
  (word) @function
  (#any-of? @_keyword "recipe" "define" "use"))

(line
  .
  (word) @_stacks
  .
  (word)
  .
  (word) @type
  .
  (word) @function
  (#eq? @_stacks "stacks"))

(line
  .
  (word) @_keyword
  .
  (word) @variable
  .
  (operator) @_equals
  (#any-of? @_keyword "capture" "let")
  (#eq? @_equals "="))

(line
  .
  (word) @_capture
  .
  (word)
  .
  (operator) @_equals
  .
  (word) @function
  (#eq? @_capture "capture")
  (#eq? @_equals "=")
  (#not-any-of? @function "language" "defaults" "define" "recipe" "when" "status" "use" "expect" "find" "capture" "skip" "optional" "either" "or" "check" "let" "output" "text" "until" "within" "and" "not" "if" "in" "contains" "starts" "with" "matches" "message" "stacks" "on" "base" "supported" "coming"))

(line
  .
  (word) @_skip
  .
  (word) @function
  (#eq? @_skip "skip")
  (#not-any-of? @function "language" "defaults" "define" "recipe" "when" "status" "use" "expect" "find" "capture" "skip" "optional" "either" "or" "check" "let" "output" "text" "until" "within" "and" "not" "if" "in" "contains" "starts" "with" "matches" "message" "stacks" "on" "base" "supported" "coming"))

(line
  .
  (word) @property
  .
  (operator) @_equals
  (#eq? @_equals "=")
  (#not-any-of? @property "let" "capture"))

(line
  .
  (word) @_base
  .
  "."
  .
  (word) @property
  (#eq? @_base "base"))
