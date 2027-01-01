# HellText

Language version 2. Draft.

HellText is a language for reading messages: SMS, notifications, emails,
any text that carries facts in a predictable shape. This document defines
it: what a recipe is, how it's written, and exactly what it does when run
against a message. The engine is
built to this document and checked against its examples. Where the engine
and this document disagree, the engine is wrong.

HellText knows nothing about any country, company, currency or
message format. Everything specific (that amounts are in shillings, that
dates are day-first, that months are written in German, that a message
comes from one bank) is written in recipes. The engine only provides
general ways of reading text.

Contents:

1. Overview
2. Terms
3. Hosts
4. Messages
5. Recipe files
6. Defaults
7. Lexical structure
8. Grammar
9. Values and types
10. Running a recipe
11. Steps
12. Matchers
13. Expressions
14. Output and stacks
15. Contracts
16. Results
17. Limits
18. The compiled form
19. Versions
20. Examples

Appendix A: Aurel's contract

---

## 1. Overview

A recipe reads one kind of message, such as a bank's card payment alert,
and turns what it finds into an **output**: a record of fields the recipe
names itself. Whoever runs the recipe takes the fields it wants, and says
which it can't do without (section 15).

A recipe is a list of **steps**. A **cursor** starts at the beginning of
the message, and each step either moves it forward, records something in a
variable, or checks something. If every step succeeds, the recipe's
`output` section turns its variables into the output. If a step fails, the
recipe fails at that step and says why.

```
recipe card_payment
  when contains "card ending"
  find "spent"
  capture amount = money
  expect "at"
  capture merchant = text until "on"
  expect "on"
  capture day = date
  output
    amount = amount
    payee = name(merchant)
    occurredAt = datetime(day, time("00:00"))
```

Recipes are data. They can't run code, loop, read anything but the
message, or run for long (section 17), so they can be shipped to devices
without an application release.

## 2. Terms

| Term | Meaning |
|---|---|
| Host | The application running recipes, which supplies currencies and time zones (section 3) |
| Caller | The part of the host asking for a message to be read, with its contract |
| Message | The text being read |
| Recipe file | Text with defaults, shared step blocks and one or more recipes |
| Recipe | Named steps and an output section that read one kind of message |
| Step | One instruction: expect, find, capture, skip, optional, either, check, let, use |
| Matcher | Something a step looks for: words, a code, money, a date… |
| Cursor | A position in the message, between two characters |
| Gap | Separator characters skipped before a matcher (section 4.3) |
| Variable | A named value recorded by `capture` or `let` |
| Output | The fields a successful recipe produces, with names it chooses (section 14) |
| Stack | A recipe's reading laid on another message's, its base, which it adds to (section 14.2) |
| Contract | The fields a caller needs from an output, and their types (section 15) |

## 3. Hosts

The language is embedded in a **host**: the application that loads recipe
files and runs them. The host supplies:

1. **Currencies.** A table of currencies: each one's code (e.g. ISO 4217
   `USD`), the number of decimal places of its minor unit, and the marks
   that can stand for it in text (symbols like `$`, `€`, `₹`, and local
   abbreviations like `Ksh`). A mark may stand for several currencies
   (`$`).
2. **Time zones.** The IANA time zone database, for `datetime` (section
   13.3) and the `timezone` default.

Each time it asks for a message to be read, a **caller** may pass a
**contract**: the output fields it needs (section 15). The language puts no
limits on which fields a recipe outputs.

A host can't change what steps, matchers or expressions mean. A recipe file
behaves identically in every host that supplies the same currencies.

## 4. Messages

### 4.1 Normalising

Before any recipe runs, the message is normalised, once:

1. Converted to Unicode NFC.
2. Every run of whitespace (any Unicode `White_Space` character, including
   line breaks and non-breaking spaces) becomes one space (U+0020).
3. Leading and trailing spaces are removed.

All positions, matching and excerpts refer to the normalised message. A
message longer than 2,000 characters after normalising isn't read (section
17). Wherever this document counts characters, it counts Unicode code
points, so `😀` is one character.

### 4.2 Words

A **word** is a maximal run of non-space characters, with leading and
trailing punctuation removed. **Punctuation** is any character in the
Unicode general category `P`. In `Paid. $1,250.00 to ACME, Inc.`, the words
are `Paid`, `$1,250.00`, `to`, `ACME` and `Inc`. Some signs are
punctuation and some aren't: `%`, `-` and `'` are, so the word in `5%` and
in `-5` is `5`; `+` (a math symbol) and `$` (a currency symbol) aren't, so
`+5` and `$5` stay whole. Gaps never skip `-` or `%` (4.3), so matchers
that read signs, like `number(signed)`, still see them.

A position is at a **word start** if the character at it is neither a
space nor punctuation, and it's at the beginning of the message or the
character before it is a space or punctuation. It's at a **word end** if
the character before it is neither, and it's at the end of the message or
the character at it is a space or punctuation. So `Paid. $1,250.00` has
word starts before `P`, `$`, `250` and `00`, and `paid` ends at a word end
in `paid-up` but not in `paidup`.

### 4.3 Gaps

Before most matchers (section 12 says which), the engine skips a **gap**:
any run of spaces and punctuation at the cursor, except these characters,
which belong to what matchers read: `- / + * # @ % & ' (` and every
character in the Unicode category `Sc` (currency symbols).

### 4.4 Case

Matching words is case-insensitive, using Unicode simple case folding
(`CaseFolding.txt`, statuses C and S), the same folding a pattern with the
`i` and `u` flags uses. Each character folds to one character, so `ẞ`
matches `ß` but `ß` doesn't match `ss`, and dotless `ı` doesn't match `i`.
Matchers and functions that care about case say so. Captured values keep
the message's own case.

## 5. Recipe files

A recipe file is a HellText file, named `*.hell`. It holds, in order:

1. A `language` line with the language version.
2. An optional `defaults` block (section 6).
3. Any number of `define` blocks: named steps shared by recipes.
4. One or more `recipe` blocks.

```
language 2

defaults
  currency "EUR"
  timezone "Europe/Berlin"
  dates day-first
  numbers "1.234,56"

define balance
  optional
    find "kontostand"
    capture balance = money

recipe card_payment
  …
  use balance
  output
    …
```

The host tries a file's recipes in the order they appear (section 16).

## 6. Defaults

`defaults` sets the context that matchers and functions use when a step
doesn't say otherwise. Every default is optional.

| Default | Example | Used by | If not set |
|---|---|---|---|
| `currency C` | `currency "KES"` | `money` without a deciding mark, `asMoney`, `money()` | `money` needs a mark that names exactly one currency |
| `timezone Z` | `timezone "Africa/Nairobi"`, `timezone "+03:00"` | `datetime` without a zone | `datetime` needs a zone |
| `dates O` | `dates day-first`, `month-first` | numeric dates | `day-first` |
| `numbers F` | `numbers "1,234.56"` | `number`, `money` | `"1,234.56"` |
| `months …` | `months "janv" "févr" "mars" …` | dates with month names | English (section 12.5) |
| `weekdays …` | `weekdays "lun" "mar" …` | dates with weekday names | English |
| `meridiem A P` | `meridiem "vorm." "nachm."`, `meridiem "am/a.m." "pm/p.m."` | 12-hour times | `am`/`a.m.` and `pm`/`p.m.` |
| `phones country C trunk T` | `phones country "44" trunk "0"` | `phone`, `asPhone` | international numbers only |
| `pivot Y` | `pivot 1970` | two-digit years | 2000 |

**Number formats** are written as an example number, which fixes the group
and decimal marks:

| Format | Group mark | Decimal mark |
|---|---|---|
| `"1,234.56"` | `,` | `.` |
| `"1.234,56"` | `.` | `,` |
| `"1 234,56"` | space | `,` |
| `"1'234.56"` | `'` | `.` |
| `"1234.56"` | none | `.` |
| `"1234,56"` | none | `,` |
| `"1,23,456.78"` | `,`, in Indian grouping (the last three digits, then pairs) | `.` |

**Currency codes** in recipes are three capital letters: `"KES"`.

**Month names:** `months` lists twelve names, January first. Each may
list alternatives separated by `/`: `months "jan/januar" "feb/februar" …`.
Each name is three or more letters; a trailing `.` is left off. Names
compare case-insensitively, and match any prefix of three or more letters,
with an optional trailing `.`. `weekdays` lists seven names, Monday first,
the same way. The `meridiem` words may also list alternatives with `/`.

**Two-digit years:** `pivot Y` gives `YY` the first year at or after `Y`
that ends in `YY`. With the default 2000, `26` is 2026; with `pivot 1970`,
`69` is 2069 and `70` is 1970.

**National phone numbers:** `phones country "44" trunk "0"` lets `phone`
read national numbers: one starting with the trunk prefix (`07911 123456`)
is that country's national form. International forms are always read.

## 7. Lexical structure

- **Indentation** is significant: two spaces per level. Tabs aren't
  allowed. A block (the steps of a recipe, `defaults`, `define`,
  `optional`, `either`, `or`, `output`, `stacks on`) is the lines indented
  one level more than the line that opens it.
- **Comments** start with `#` and run to the end of the line, except inside
  strings and patterns.
- **Blank lines** are ignored.
- **Strings** are in double quotes: `"sent to"`. Inside one, `\"` is a
  quote and `\\` a backslash; no other escapes. Strings may hold any
  Unicode text.
- **Patterns** are regular expressions between slashes, followed by any of
  the flags `i`, `s` and `u`: `/A\/C\s+(XX\d{4})/i`. Inside one, `\/` is a
  slash (section 12.9).
- **Numbers** are digits with an optional decimal part: `10`, `0.5`.
- **Names** (variables, recipes, define blocks) start with a lowercase
  ASCII letter, followed by ASCII letters, digits or `_`: `amount`,
  `agent_number`. Reserved, and so not names: `language`, `defaults`,
  `define`, `recipe`, `when`, `status`, `use`, `expect`, `find`,
  `capture`, `skip`, `optional`, `either`, `or`, `check`, `let`, `output`,
  `text`, `until`, `within`, `words`, `and`, `not`, `if`, `in`,
  `contains`, `starts`, `with`, `matches`, `none`, `true`, `false`,
  `message`, `end`. The words `stacks`, `on`, `base`, `minute`,
  `minutes`, `hour` and `hours` mean something only in a `stacks on`
  section (14.2), so they're still names.
- **Ids** name what a host reads a stack's base with (14.2): lowercase
  ASCII letters and digits, in parts joined by single `-`, starting with a
  letter, at most 50 characters: `send-to-till`, `bank-2`.
- **`.`** joins `base` and a field name, with no spaces: `base.amount`.
- **Keywords and matcher names** are lowercase. Function names are written
  as in section 13.3.

## 8. Grammar

In EBNF. `INDENT` and `DEDENT` open and close a block; `NL` ends a line.

```
file         = "language" NUMBER NL [ defaults ] { define } recipe { recipe } ;
defaults     = "defaults" NL INDENT { default NL } DEDENT ;
default      = WORD { WORD | STRING | NUMBER } ;
define       = "define" NAME NL INDENT step { step } DEDENT ;
recipe       = "recipe" NAME NL INDENT
                 [ "status" ( "supported" | "coming" ) NL ]
                 { "when" condition NL }
                 { step }
                 [ output [ stacks ] ]
               DEDENT ;

step         = ( expect | find | capture | skip | check | let | use ) NL
             | optional | either ;
expect       = "expect" alternatives ;
find         = "find" alternatives [ "within" NUMBER "words" ] ;
capture      = "capture" NAME "=" capturable
             | "capture" PATTERN ;
skip         = "skip" ( alternatives | NUMBER "words" ) ;
check        = "check" expression ;
let          = "let" NAME "=" expression ;
use          = "use" NAME ;
optional     = "optional" NL INDENT step { step } DEDENT ;
either       = "either" NL INDENT step { step } DEDENT
               "or" NL INDENT step { step } DEDENT
               { "or" NL INDENT step { step } DEDENT } ;

capturable   = alternatives
             | "text" "until" alternatives ;
alternatives = matcher { "|" matcher } ;
matcher      = [ "~" ] STRING
             | MATCHERNAME [ "(" options ")" ]
             | "words" "(" NUMBER [ ".." NUMBER ] ")"
             | PATTERN
             | "end" ;
options      = option { "," option } ;
option       = WORD { WORD | NUMBER | STRING | range } ;
range        = NUMBER ".." NUMBER ;

condition    = test { "and" test } ;
test         = [ "not" ] ( "contains" alternatives
                         | "starts" "with" alternatives
                         | "matches" PATTERN ) ;

output       = "output" NL INDENT { field NL } DEDENT ;
field        = NAME "=" ( expression [ "if" expression ]
                             | "message" [ "until" alternatives ] ) ;

stacks       = "stacks" "on" ID ID NL
               INDENT base NL { base NL } DEDENT ;
base         = "base" "." NAME ( "=" | "contains" ) expression ;

expression   = or-expr ;
or-expr      = and-expr { "or" and-expr } ;
and-expr     = not-expr { "and" not-expr } ;
not-expr     = [ "not" ] compare ;
compare      = sum [ ( "=" | "!=" | "<" | "<=" | ">" | ">=" ) sum
                   | NUMBER ".." NUMBER
                   | "in" "[" literal { "," literal } "]" ] ;
sum          = term { ( "+" | "-" ) term } ;
term         = unary { "*" unary } ;
unary        = [ "-" ] atom ;
atom         = literal | NAME | call | "(" expression ")" ;
call         = FUNCNAME "(" [ expression { "," expression } ] ")" ;
literal      = STRING | NUMBER | "true" | "false" | "none" ;
```

`MATCHERNAME` is a matcher from section 12 and `FUNCNAME` a function from
section 13.3. Output fields are `NAME`s, like variables. `ID` is an id
(section 7).

Inside `check`, `let` and `output`, `or` and `and` are logical operators.
In `either` blocks, `or` opens the next branch; the two never appear in the
same place.

## 9. Values and types

| Type | Holds | Written in output as |
|---|---|---|
| `text` | A string | `"Acme Inc"` |
| `number` | A decimal number | `1234.5` |
| `money` | An amount in minor units, and a currency code | `{ "amount": 125000, "currency": "EUR" }` |
| `date` | A calendar day | `"2026-10-03"` |
| `time` | A time of day, optionally with a zone | `"14:05:00"`, `"14:05:00+02:00"` |
| `datetime` | A moment with a UTC offset | `"2026-10-03T14:05:00+02:00"` |
| `phone` | A phone number as written, without separators | `"+447911123456"` |
| `boolean` | `true` or `false` | `true` |
| `none` | No value: an optional capture that didn't happen | not written |

A variable that's never set is `none`. Setting a variable again replaces
its value. An expression may only read variables that some step of the
recipe, or of a define it uses, can set; reading any other name doesn't
compile, so a misspelt name is caught.

## 10. Running a recipe

1. **Guards.** If any `when` condition is false, the recipe **doesn't
   apply** and stops (section 16). Conditions look at the whole message,
   not the cursor.
2. **Coming recipes.** With `status coming`, the recipe stops and the
   result is **unsupported**. Its steps, if any, don't run.
3. **Steps.** The cursor starts at 0 with no variables. Steps run in order;
   each succeeds (possibly moving the cursor and setting variables) or
   fails.
4. **Failure.** If a step fails, the recipe fails there. The failure
   records the step's line, what it expected, and up to the next five
   words at the cursor.
5. **Output.** If every step succeeds, the output section runs (section
   14). If it can't produce a valid output, the recipe fails at its output.

**No backtracking.** Once a step succeeds, it's never retried another way,
even if a later step fails. A matcher with choices takes the first choice
that matches by the rules in section 12, and keeps it. Each step does one
thing, at one place.

**Text after the last step is ignored,** unless the recipe ends with
`expect end`.

## 11. Steps

### 11.1 expect

`expect X` succeeds if `X` matches at the cursor (after a gap, for matchers
that skip one), and moves the cursor past the match.

### 11.2 find

`find X` looks for the earliest word start at or after the cursor where `X`
matches, and moves the cursor past the match. Patterns may match at any
position, not only word starts. With `within N words`, only the next `N`
words are searched. With alternatives, the earliest position wins; at the
same position, the one listed first. Fails if nothing matches. For `number`
and `money` with `signed`, a `-` or `(` right before a word start is tried
first, so `-$125.00` keeps its sign. Such a match starts at the sign, so
`find number | money(signed)` on `-500` takes the money, which starts
first. A `+` isn't punctuation (4.2), so `+125.00` is a word of its own and
is read from its sign anyway. The same holds wherever a matcher is looked
for at word starts (`text until`, `contains`).

### 11.3 capture

`capture v = X` matches `X` at the cursor like `expect`, records its value
in `v`, and moves past it. The value has the matcher's type.

`capture v = text until X` records the text from the cursor (after a gap)
up to the earliest word start where `X` matches, with trailing gap
characters removed. The cursor moves to that word start; `X` is **not**
consumed. Fails if `X` isn't found or the text would be empty.

`capture /…/` matches a pattern at the cursor and sets one `text`
variable per named group (`(?<name>…)`). A group that didn't take part in
the match sets its variable to `none`. The cursor moves past the whole
match. The pattern must have at least one named group.

### 11.4 skip

`skip X` is `expect X` without recording anything. `skip N words` moves
past the next `N` words; it fails if there are fewer.

### 11.5 optional

`optional` runs its block. If every step in it succeeds, its cursor and
variables stand. If any fails, the cursor and every variable go back to how
they were before the block, and the recipe carries on. It never fails.

### 11.6 either / or

`either` runs its first branch; if that fails, the cursor and variables go
back and the next `or` branch runs, and so on. The first branch to succeed
wins. If all fail, the step fails, reporting the branch that got furthest
into the message.

### 11.7 check

`check E` succeeds if `E` is `true`, and fails if it's `false` or `none`.

### 11.8 let

`let v = E` sets `v` to the value of `E`. It never moves the cursor or
fails; if `E` can't be worked out, `v` is `none`.

### 11.9 use

`use d` runs the steps of `define d` in place. Define blocks may `use`
others, but not themselves, directly or through others.

### 11.10 Guards and status

`when` conditions come before the first step. `contains X` is true if `X`
matches at any word start in the message; `starts with X` if it matches at
position 0; `matches /…/` if the pattern matches anywhere. `not` negates
one test. Several `when` lines must all be true.

`status` is `supported` (the default) or `coming`. A coming recipe
recognises a kind of message that isn't read yet, so it's reported as
unsupported rather than unreadable.

## 12. Matchers

Each matcher, at a position, either matches a stretch of the message and
produces a value, or doesn't. "At the cursor" means after a gap, except
for `end`.

### 12.1 Words: "…"

`"payment received"` matches those words in order, with any gap between
them, at a word start. Each word compares case-insensitively (4.4) and
must end at a word end (4.2), so `"paid"` doesn't match `paidup`.

`~"…"` also allows one edit (a letter added, removed, changed, or swapped
with its neighbour) in each word of five or more letters. Shorter words
must match exactly. The exact word is tried first, then a word of the same
length, one fewer and one more character; a space is never part of an
edit.

Value: `text`, the words as they appear.

### 12.2 code

A maximal run of letters and digits at a word start.

| Option | Requires |
|---|---|
| `length N`, `length N..M` | That many characters |
| `caps` | Every letter uppercase |
| `letters`, `digits` | Only letters, only digits |
| `mixed` | At least one letter and one digit |
| `ascii` | Only ASCII letters and digits |

Without options: 1 to 40 characters. Value: `text`.

### 12.3 number

Digits in a number format (the `numbers` default, or the `format`
option): group marks only between groups of the right size, then
optionally the decimal mark and one or more digits. A number written
without group marks may have any number of digits (`1234567`). A group
mark followed by a digit starts a group; if the groups are the wrong size
(`1,50.00`), the matcher fails rather than reading part of the number. A
mark not followed by a digit ends the number (`70.` and `70, 80` read
`70`).

| Option | Means |
|---|---|
| `format "…"` | This number format instead of the default |
| `integer` | No decimal part: `12.5` doesn't match |
| `signed` | A leading `-` or `+` is allowed |
| `min N`, `max N` | The value must be within the bounds |

Value: `number`.

### 12.4 money

A number (as in 12.3) with an optional **currency mark** right before or
after it, with or without a space between:

- a currency code from the host's table (`USD`, `EUR`, `KES`). Before the
  number, any case counts. After it, the code must be in capitals:
  `500 USD` is USD. A code written any other way after the number makes
  the matcher fail there, so `500 usd`, `500 Usd` and `500 all good` (with
  ALL in the table) aren't money. A search moves on to the next amount, or
- a mark the host lists for a currency (`$`, `€`, `£`, `₹`, `Ksh`),
  compared case-insensitively. A mark that ends in a letter may be
  followed by `.` (`Rs.`), so `Rs.500` is 500. A code can't: `KES.50`
  isn't money. After a symbol, the number may start at its decimal point
  when it has no more decimals than the currency's minor unit: `$.50` and
  `₹.50` are 0.50. Any other `.` right after a symbol shortens it, so
  `₹.500` is 500 and `$. 50` is 50.

The longest mark wins (`US$` over `$`). A mark that ends in a letter can't
run on into a word: `5 KESX` has no mark.

The currency is:

- with a mark that names one currency, that currency (`€5` is EUR, whatever
  the default);
- with a mark that names several, the `currency` option or default if it's
  one of them, else the matcher fails (`$5` with `currency "EUR"`);
- without a mark, the `currency` option or default, else the matcher fails.

The currency must be in the host's table. The number may have at most as
many decimals as the currency's minor unit, or up to two if the extra ones are
zeros (`JPY 500.00`; not `JPY 1.000`, which could be a thousand), and the amount
in minor units must be at most 2<sup>53</sup> − 1.

| Option | Means |
|---|---|
| `currency "C"` | The currency when the mark doesn't settle it |
| `mark required`, `mark none` | A mark must be, or must not be, present |
| `marks "A" "B" …` | Only these marks and codes count |
| `format "…"`, `signed` | As for `number` |
| `negative "A" "B" …` | Words right after the amount, with or without a space, that make it negative (`CR`, `DR`) |

With `signed`, `-125.00`, `-$125.00`, `$-125.00`, `(125.00)` and
`($125.00)` are negative.

Value: `money`, in minor units: `$1,250.00` is 125000 (in USD, with
`currency "USD"`); `1.250,5 €` with `format "1.234,56"` is 125050 EUR.

### 12.5 date

A calendar day in one of these layouts. `sep` is `/`, `-`, `.` or a
space, the same within one date. Numeric dates follow the `dates` default
or the `order` option, except that a date starting with four digits is
always year-first.

| Layout | Examples |
|---|---|
| Numeric, day-first | `3/10/26`, `03.10.2026` |
| Numeric, month-first | `10/3/26` |
| Numeric, year-first | `2026-10-03`, `2026/10/03` |
| Day, month name, year | `3 Oct 2026`, `03-Oct-2026`, `3. Okt. 2026`, `3rd October 2026` |
| Month name, day, year | `Oct 3, 2026`, `October 3rd 2026` |
| Any of these after a weekday | `Fri, 3 Oct 2026` (the weekday is read and ignored) |

Days and months are 1 or 2 digits; years are 4 digits, or 2 digits with
the `pivot` default. A day or month name may be followed by `.` when a
space comes next (`3. Okt. 2026`). A weekday is followed by an optional
`,` and a space. A day may have an ordinal
ending (`st`, `nd`, `rd`, `th`). Month and weekday names come from the
`months` and `weekdays` defaults, or English. The day must exist.

| Option | Means |
|---|---|
| `order day-first`, `month-first` | For numeric dates |
| `year optional` | Also a date without a year, taking the year that puts it closest to, and not after, the day the recipe runs (in the `timezone` default, or UTC) |

Value: `date`.

### 12.6 time

| Option | Reads |
|---|---|
| `12h` | `H:MM` or `H:MM:SS`, optionally a space, then an AM or PM word. `H` is 1 to 12 |
| `24h` | `H:MM` or `H:MM:SS`, `H` from 0 to 23; with `compact`, also `HHMM` |
| `either` (the default) | 12-hour if an AM or PM word follows, otherwise 24-hour |
| `zone` | Also a zone right after, if there is one: `UTC`, `GMT`, `Z`, `+03:00`, `+0300`, `GMT+3`. An offset on its own needs its minutes, so `+3` isn't read |

The AM and PM words are the `meridiem` default. `12:05 AM` is 00:05;
`12:30 PM` is 12:30.

Value: `time`, with the zone if `zone` read one.

### 12.7 phone

A phone number, either:

- **international:** `+` or `00`, then 8 to 15 digits in all, or
- **national:** only with the `phones` default or the `country` option,
  the trunk prefix, then the national number (7 to 12 digits after it).

Digits may be grouped with single spaces, dashes, dots or parentheses
(`+1 (555) 010-9999`); the number ends at a separator that no digit
follows. Any digit after the first three may be masked with `*`, `x`, `X`
or `•`, as long as at least four digits show; `x` and `X` only right after
a digit or another mask (`0700xxx002`, not `0700 xxx 002`). Nothing that
continues a word may follow the number.

| Option | Means |
|---|---|
| `country "C" trunk "T"` | National numbers of that country, as in the `phones` default |
| `digits N..M` | How many digits and masks, in all |

Value: `phone`, as written without separators: `+15550109999`,
`07911123456`, `0700***002`.

### 12.8 word and words

`word` matches one word: the run of non-space characters at the cursor,
without its leading and trailing punctuation (section 4.2). `words(N)`
matches exactly `N` words; `words(N..M)` matches as many as there are, at
least `N` and at most `M`, skipping spaces and punctuation between them.
Value: `text`, from the first word to the end of the last.

### 12.9 pattern

`/…/` is a regular expression with the full syntax of JavaScript
(ECMAScript 2022): classes and escapes, `.`, groups, named groups
`(?<name>…)`, non-capturing groups, alternatives, greedy and lazy
quantifiers, anchors (`^ $ \b \B`), look-ahead and look-behind,
back-references (`\1`, `\k<name>`), and Unicode property escapes (`\p{L}`,
with `u`). Flags: `i` (ignore case), `s` (`.` matches everything) and `u`
(Unicode mode). Messages are normalised to single spaces, so there are no
line breaks to match.

| Use | Behaviour |
|---|---|
| `expect /…/`, `skip /…/` | Must match at the cursor, after a gap |
| `find /…/` | The earliest match at or after the cursor, at any position |
| `capture v = /…/` | At the cursor; `v` is group 1 if there is one, else the whole match |
| `capture /…/` | At the cursor; one variable per named group (11.3) |
| `text until /…/` | Up to the earliest match after the cursor |
| `when matches /…/` | Anywhere in the message |

In steps, a pattern sees the message from the cursor on: `^` is the
cursor's position, and look-behind can't see before it. In `when matches`,
it sees the whole message. `$` is the end of the message. A recipe can therefore read a whole
message with one pattern and the `as…` functions (section 13.3).

**Safety.** A pattern is refused when compiling, with the part at fault
named, if it:

- applies a quantifier that can repeat more than once (`*`, `+`, `{n,}`,
  `{n,m}` with `m` over 1) to something that contains a quantifier with a
  choice of count (`(a+)+`, `(\w*\s?)*`, `(\d{1,3},?)+`, `(a?){30}`), or
- applies such a quantifier to a group of alternatives that **overlap**:
  two of them can start with the same character, or both can match
  nothing (`(a|ab)*`, `(\d|\w)+`, `(ab|ac)+`, `(a|a){1,40}`; write
  `(a(?:b|c))+` instead), or
- has two unbounded quantifiers in a row that can match the **same
  text**: nothing stands between them that the first can't match and
  can't be left out (`.*.*`, `\d+,?\d*`, `.*x.*x`, `(?:.*|z).*`; write
  `\d+(?:,\d+)?` or use `text until`). A group counts when one of its
  alternatives can end with such a quantifier, or
- sets flags inside the pattern (`(?i:…)`), or
- is longer than 1,000 characters.

Characters are compared as the pattern's flags make them: with `i`, `(a|A)+`
overlaps. A back-reference may start with anything, and so may an escape in
a class that names no character, such as `[\B]`.

Everything else is allowed. A pattern the check lets through can still
be slow, so matching also stops at a step limit (section 17). Value:
`text`.

### 12.10 end

Matches only if nothing but gap characters remain, and consumes them. It
has no value, so it can't be captured; `text until end` reads to the end of
the message.

## 13. Expressions

### 13.1 Operands

Literals (`"EUR"`, `10`, `true`, `none`), variables and function calls.

### 13.2 Operators

| Operator | Operands | Result |
|---|---|---|
| `+`, `-` | numbers; two `money` of one currency; `money` and a number | number or money |
| `+` | two `text` | the texts joined: `"MPESA REF: " + code` |
| `*` | numbers; `money` and a number | number or money |
| unary `-` | a number or money | the same, negated |
| `=`, `!=` | two values of one type | boolean |
| `<`, `<=`, `>`, `>=` | numbers, money of one currency, dates, times, datetimes | boolean |
| `X N..M` | a number | `N <= X <= M` |
| `X in [a, b]` | any | `X` equals one of them |
| `and`, `or`, `not` | booleans | boolean |

A `money` and a number combine in major units: `fee > 0`, `price * 2`.
Numbers are exact decimals, so `0.1 + 0.2 = 0.3`. Text joins only with
text: `"Ref " + 1` is `none`, so a number never turns into text by
accident. A `money` result is
rounded to its currency's minor unit, half away from zero. Two values of
different types are never equal (`1 = "1"` is `false`); ordering them, or
using an operator on values it doesn't take, gives `none`. Times compare
only when both or neither have a zone. Text compares exactly, case
included.

### 13.3 Functions

| Function | Returns |
|---|---|
| `words(t)`, `letters(t)`, `digits(t)`, `length(t)` | Counts in text `t` |
| `caps(t)` | `true` if no letter in `t` is lowercase |
| `upper(t)`, `lower(t)`, `trim(t)` | Text; `trim` removes spaces at both ends |
| `name(t)` | Each word capitalised and the rest lowercase, single-spaced, and each part of a hyphenated word too: `JANE  DOE` → `Jane Doe`, `EXAMPLE-TOWN` → `Example-Town`. A word already in mixed case keeps its capitals, only its first letter raised: `JaneAnn`, `mcDonald` → `McDonald`. A bracket or quote before a word doesn't count as its first letter: `(BROWN)` → `(Brown)` |
| `replace(t, from, to)` | `t` with every `from` replaced by `to` |
| `datetime(d, t)` | A datetime from a date and a time, in the time's zone, or else the `timezone` default |
| `datetime(d, t, zone)` | The same in `zone`, whatever zone `t` has: an offset (`"+03:00"`) or an IANA name (`"Europe/Berlin"`) |
| `time(t)` | A time from text, as by `time` |
| `money(n)`, `money(n, currency)` | Money from a number in major units |
| `asMoney(t)`, `asMoney(t, currency)` | `t` read as by `money` |
| `asNumber(t)` | `t` read as by `number` |
| `asDate(t)`, `asDate(t, order)` | `t` read as by `date` |
| `asTime(t)`, `asTime(t, clock)` | `t` read as by `time`, `clock` being `"12h"`, `"24h"` or `"either"` |
| `asPhone(t)` | `t` read as by `phone` |
| `coalesce(a, b, …)` | The first argument that isn't `none` |
| `received()` | When the message arrived, as given by the caller (or now), as a datetime in the `timezone` default, or UTC: for messages that don't say when |

The `as…` functions read the whole of `t`, after trimming, and return
`none` unless all of it is what they read.

With an IANA zone, `datetime` takes the offset in force at that local time.
A time that happens twice, when clocks go back, takes its first offset; one
that's skipped, when they go forward, takes the offset from before the
change.

### 13.4 None

An operator or function with a `none` operand returns `none`, except
`coalesce`, and `=` and `!=` (`none = none` is `true`). `check` with `none`
fails; `if` with `none` is false.

## 14. Output and stacks

### 14.1 Fields

`output` lists the fields a successful recipe produces. **Field names are
the recipe's own:** any name (section 7), chosen to suit what it read
(`amount`, `payee`, `agentNumber`, `limitLeft`). A recipe can output more
than any caller uses today, so that later callers find it there.

- `field = E` sets the field to the value of `E`, with that value's type.
- `field = E if C` sets it only when `C` is true.
- `field = message` is the whole normalised message;
  `field = message until X` is the message up to the first word start where
  `X` matches, without the space before it, or the whole message if `X`
  isn't found. Both are `text`; an empty one is `none`.
- A field whose value is `none` is left out of the output.
- A field may be set once. Setting it twice doesn't compile.

The output is an object of field name → value, written as in section 9:

```json
{
  "code": "UJ00000001",
  "type": "debit",
  "amount": { "amount": 7000, "currency": "KES" },
  "occurredAt": "2026-10-02T20:14:00+03:00",
  "payee": "Paul Smith",
  "phone": "0700000002"
}
```

Variables that aren't used in `output` aren't part of it.

### 14.2 Stacks

One payment often sends two messages, from two sources: paying a bank's
customer from a mobile money wallet brings the wallet's confirmation
("sent to Lakeside Bank"), then the bank's, naming who the money went to.
A recipe for the second message can say it **stacks on** the first: its
reading belongs on top of the other's, the **base**, and adds to it. The
recipe only says how to recognise the base, with values it read; the host
finds the base and decides what stacking does.

```
  output
    …
  stacks on mobile-money send-to-paybill
    base.sourceId = ref
    base.amount = amount
    base.payee contains "Lakeside"
```

- `stacks on P A` names the base by what the host reads it with: two ids
  (section 7), in Aurel a plugin and one of its abilities.
- How far apart the two messages may be, and which comes first, is the
  host's to say: the recipe says only what the base is.
- Each line below compares one of the base's output fields with a value
  from this recipe, and every line must hold:
  - `base.F = E`: the base's field `F` equals the value of `E`, as `=`
    compares (13.2): money of one currency and amount, text exactly.
  - `base.F contains E`: the base's field `F` is text that contains the
    text of `E`, in any case (4.4).
- `F` is any field name. Which fields a base has is up to the recipe that
  reads it, so `F` isn't checked against it. `E` is an expression over the
  recipe's variables, as in `output`. An `E` that can only be `none`, or
  that can't be text after `contains`, doesn't compile.
- A field may be compared with `=` once, and with `contains` any number of
  times: `base.payee contains "Lakeside"` and `base.payee contains "Paybill"`.
- `stacks on` comes once, after `output`, with at least one line. It needs
  `language 2` (section 19).

When the recipe succeeds, its result carries the stack with each value
worked out, written as in section 9:

```json
{
  "plugin": "mobile-money",
  "ability": "send-to-paybill",
  "match": [
    { "field": "sourceId", "op": "equals", "value": "UK00000002" },
    { "field": "amount", "op": "equals", "value": { "amount": 55000, "currency": "KES" } },
    { "field": "payee", "op": "contains", "value": "Lakeside" }
  ]
}
```

If a value is `none`, or a `contains` value isn't text, that line can't
hold, so neither can the stack: the result has no stack, and the reading
stands on its own. The output is the same either way.

## 15. Contracts

A caller says what it needs from an output with a **contract**: a list of
fields, each with:

| Part | Means |
|---|---|
| `name` | The field's name |
| `type` | One of the types in section 9 (but `none`), or `any` |
| `required` | Whether the output must have it. Default: no |
| `values` | For `text`: the values allowed, e.g. `["debit", "credit"]` |
| `min`, `max` | For `number` and `money` (in major units): the bounds, inclusive |
| `positive` | For `number` and `money`: more than 0 |
| `maxLength` | For `text`: the most characters allowed |
| `cut` | For `text` with `maxLength`: cut a longer value instead of refusing it |
| `currency` | For `money`: must be in this currency, or in the same currency as another field (`"same as amount"`), when that field is money |

When a recipe's output is ready, it's checked against the contract:

- every `required` field must be present;
- every field the contract lists, if present, must have its type and meet
  its limits (after cutting, where `cut` is set);
- fields the contract doesn't list are kept as they are.

If the check fails, **the recipe fails at its output** with a reason
naming the field, and the next recipe is tried (section 16):

```
sent, output: missing required field "occurredAt"
sent, output: field "type" must be one of "debit", "credit", got "out"
sent, output: field "amount" must be money, got text
```

A caller without a contract gets every successful output as it is.

**Checking ahead.** A host may also check a recipe file against a contract
without a message. The engine then reports, for each recipe, any
`required` field it never sets, and any field whose expression can't have
the contract's type. These are warnings for whoever writes the recipe, not
errors: the file still compiles, since other callers may need other
fields.

## 16. Results

The host runs a file's recipes in order on a message, which gets exactly
one result:

| Result | When |
|---|---|
| `match` | The first recipe that applies, succeeds and meets the contract: its name and output, and its stack when it has one (14.2) |
| `unsupported` | No recipe succeeded, and a `coming` recipe applied before any supported recipe that applied |
| `unreadable` | A supported recipe applied, but none succeeded or met the contract |
| `none` | No recipe applied |

An `unreadable` result carries the failure of the recipe that got furthest
into the message: the recipe's name, the step's line, what was expected,
and up to the next five words at the cursor, after the gap, as written.
"Furthest" is the cursor's position when the recipe failed; a recipe that
failed at its output got as far as its last step's cursor. On a tie, the
earlier recipe's failure is kept. Inside `either`, the same rule picks the
branch.

```
card_payment, line 9: expected date, found "yesterday at 14:05"
```

## 17. Limits

| Limit | Value |
|---|---|
| Message length, after normalising | 2,000 characters |
| Recipes per file | 100 |
| Steps per recipe, counting `optional` and `either` blocks, `use` lines and the steps of the defines they use | 200 |
| Nesting of `optional` and `either`, through defines | 4 levels |
| Pattern length | 1,000 characters |
| Variables per recipe | 50 |
| Text a recipe makes (with `+` or `replace`) | 10,000 characters |
| A number a recipe makes (with `+`, `-` or `*`) | 40 digits, 40 decimal places |
| Expressions nested inside each other | 64 levels |
| Pattern steps on one message, for all patterns together | 1,000,000 |

A message over the length limit has the result `none`. Text or a number
made past its limit is `none`, so a recipe can't make values grow without
end. A file over any other limit, except pattern steps, doesn't compile.

A step is one try of one part of a pattern at one place in the message.
All of a file's patterns share the step limit on a message. When they pass
it, reading stops and no later recipe is tried. So one recipe's slow
pattern makes the whole message unreadable, even when another recipe would
have read it. The result is `unreadable`, and its failure is "a pattern
took too long" at the recipe, and the line or output, that passed it:

```
card_payment, line 4: a pattern took too long
```

## 18. The compiled form

A recipe file compiles to JSON, which is what's stored, shipped and run.
This is section 20.2 compiled, shortened:

```json
{
  "language": 2,
  "defaults": { "currency": "USD", "timezone": "America/New_York", "dates": "month-first" },
  "defines": {},
  "recipes": [
    {
      "name": "card_payment",
      "line": 8,
      "status": "supported",
      "when": [ { "contains": [ { "words": ["card", "ending"] } ] } ],
      "steps": [
        { "line": 10, "op": "find", "match": [ { "words": ["spent"] } ] },
        { "line": 11, "op": "capture", "name": "amount", "match": [ { "money": { "mark": "required" } } ] },
        { "line": 13, "op": "capture", "name": "merchant", "until": [ { "words": ["on"] } ] }
      ],
      "output": {
        "type": { "line": 19, "value": { "value": "debit" } },
        "payee": { "line": 21, "value": { "call": "name", "args": [ { "var": "merchant" } ] } }
      }
    }
  ]
}
```

| Part | Compiled as |
|---|---|
| Words | `{ "words": ["sent", "to"] }`, with `"fuzzy": true` for `~` |
| A matcher | `{ "money": { …options } }`; `word` and `words(N..M)` are `{ "word": { "min": N, "max": M } }`; `end` is `{ "end": true }` |
| A pattern | `{ "pattern": { "source": "…", "flags": "i" } }` |
| `when` | One test per condition, `and` included: `contains`, `startsWith` or `matches`, with `"not": true` |
| A step | `line`, `op`, and its parts: `match`, `within`, `name`, `until`, `pattern` and `groups`, `words`, `expr`, `steps` (`optional`), `branches` (`either`) |
| A literal | `{ "value": "EUR" }`; `none` is `null` |
| A variable | `{ "var": "amount" }` |
| A call | `{ "call": "name", "args": [ … ] }` |
| An operator | `{ "op": "+", "left": …, "right": … }`; `neg` and `not` take `arg`; `range` has `arg`, `min`, `max`; `in` has `arg`, `values` |
| An output field | `line`, and `value` with an optional `if`, or `message` with an optional `until` |
| A stack | The recipe's `stacksOn`: `plugin`, `ability` and `match`, a list of `field`, `op` (`"equals"` or `"contains"`) and `value`, an expression. Only in language 2 |

Every step and output field keeps its source line, for failure messages;
a stack's lines don't, since they never fail.
The JSON schema is part of the engine, which checks a compiled file when
loading it: its shape, with no unknown keys, and everything a compiled file
promises: patterns are valid and safe (12.9), formats, zones and codes are
valid, `use` names a define, no define uses itself, and the limits hold
(section 17). A file that fails the check isn't run.

## 19. Versions

`language 2` is this document. `language 1` is the same without stacks
(14.2). Later versions may add steps, matchers, options, defaults,
functions and sections, and never change what an existing recipe means.
An engine runs files for its own version and earlier ones, and refuses
later ones when loading them, with the reason "needs a newer version";
messages for a refused file are `unreadable`, with that reason. So an
engine for language 1 refuses a language 2 file, stacks or not. New files
use the latest version.

## 20. Examples

These recipes are examples written for this document, not part of the
language; each shows it reading a different kind of message. The engine's
tests include every one, run with a host whose currency table has at least
`USD` (`$`), `EUR` (`€`), `GBP` (`£`), `INR` (`₹`) and `KES` (`Ksh`), and
with the contract in Appendix A.

### 20.1 A mobile money confirmation

```
language 2

defaults
  currency "KES"
  timezone "Africa/Nairobi"
  dates day-first
  phones country "254" trunk "0"

define tail
  optional
    find "balance is" | "balance was"
    capture balance = money
  optional
    find "transaction cost"
    capture cost = money

recipe sent
  when contains "sent to" and not contains "for account"
  capture code = code(length 10, caps)
  expect ~"confirmed"
  capture amount = money
  expect "sent to"
  capture person = text until phone | "on"
  optional
    capture phone = phone
  expect "on"
  capture day = date
  expect "at"
  capture clock = time(12h)
  use tail
  check words(person) 1..6
  output
    sourceId = code
    type = "debit"
    amount = amount
    occurredAt = datetime(day, clock)
    payee = name(person)
    fee = cost if cost > 0
    balanceAfter = balance
    phone = phone
    excerpt = message until "amount you can transact" | "see all your"

recipe paybill
  status coming
  when contains "sent to" and contains "for account"
```

| Message | Result |
|---|---|
| `UJ00000001 Confirmed. Ksh70.00 sent to PAUL  SMITH 0700000002 on 2/10/26 at 8:14 PM. New M-PESA balance is Ksh3,836.10. Transaction cost, Ksh0.00.  Amount you can transact within the day is 493,149.00. See all your balances now https://saf.cx/iqIzU` | `match`: sourceId `UJ00000001`, type `debit`, amount 7000 KES, occurredAt `2026-10-02T20:14:00+03:00`, payee `Paul Smith`, fee empty, balanceAfter 383610 KES, phone `0700000002`, excerpt up to `Ksh0.00.` |
| The same with `Ksh 70.00`, `KES70.00`, `02/10/2026`, `8:14PM`, `8:14 p.m.`, `0700 000 002`, `+254700000002`, `0700***002`, no phone, lowercase `confirmed`, `Confimred`, or line breaks | The same match (`phone` as written, or left out) |
| `UJ00000001 Confirmed. Ksh500.00 sent to KPLC PREPAID for account 12345678 on 2/10/26 at 8:14 PM …` | `unsupported` |
| `UJ00000001 Confirmed. Ksh70.00 sent to PAUL SMITH 0700000002 on 2026-10-02 at 20:14. New M-PESA balance is Ksh3,836.10.` | `unreadable`: `sent, line 29: expected time, found "20:14. New M-PESA balance is"`. `2026-10-02` reads as a date (four digits first: year-first), but `time(12h)` needs an AM or PM word |
| `UJ00000001 Confirmed. Ksh70.00 sent to PAUL SMITH 0700000002 on 2026-10-02 at 20:14. New M-PESA balance is Ksh3,836.10.` with `clock = time` instead of `time(12h)` | `match`, occurredAt `2026-10-02T20:14:00+03:00` |
| `Your OTP is 123456` | `none` |

### 20.2 A card alert, month-first, in dollars

```
language 2

defaults
  currency "USD"
  timezone "America/New_York"
  dates month-first

recipe card_payment
  when contains "card ending"
  find "spent"
  capture amount = money(mark required)
  expect "at"
  capture merchant = text until "on"
  expect "on"
  capture day = date
  expect "at"
  capture clock = time
  output
    type = "debit"
    amount = amount
    payee = name(merchant)
    occurredAt = datetime(day, clock)
```

| Message | Result |
|---|---|
| `Chase: You spent $1,250.00 at WHOLE FOODS MKT on 10/03/2026 at 2:05 PM with card ending 4521.` | `match`: debit, 125000 USD, payee `Whole Foods Mkt`, occurredAt `2026-10-03T14:05:00-04:00` |
| `Chase: You spent 1,250.00 at WHOLE FOODS MKT on 10/03/2026 at 2:05 PM with card ending 4521.` | `unreadable`: `card_payment, line 11: expected money, found "1,250.00 at WHOLE FOODS MKT"` |

### 20.3 A European bank, in German, with comma decimals

```
language 2

defaults
  currency "EUR"
  timezone "Europe/Berlin"
  dates day-first
  numbers "1.234,56"
  months "jan/januar" "feb/februar" "mär/märz" "apr/april" "mai" "jun/juni" "jul/juli" "aug/august" "sep/september" "okt/oktober" "nov/november" "dez/dezember"

recipe incoming
  when contains "gutschrift"
  find "gutschrift"
  capture amount = money
  expect "von"
  capture sender = text until "am"
  expect "am"
  capture day = date
  output
    type = "credit"
    amount = amount
    payee = sender
    occurredAt = datetime(day, time("00:00"))
```

| Message | Result |
|---|---|
| `Gutschrift 1.250,50 € von Max Mustermann am 3. Okt. 2026` | `match`: credit, 125050 EUR, payee `Max Mustermann`, occurredAt `2026-10-03T00:00:00+02:00` |

### 20.4 One pattern for the whole message

```
language 2

defaults
  currency "GBP"
  timezone "Europe/London"

recipe transfer
  capture /^Payment of £(?<amount>[\d,]+\.\d{2}) to (?<to>.+?) on (?<day>\d{2}\/\d{2}\/\d{4})/
  output
    type = "debit"
    amount = asMoney(amount)
    payee = to
    occurredAt = datetime(asDate(day), time("00:00"))
```

| Message | Result |
|---|---|
| `Payment of £45.00 to J Smith on 03/10/2026. Ref 9921.` | `match`: debit, 4500 GBP, payee `J Smith`, occurredAt `2026-10-03T00:00:00+01:00` |

### 20.5 Steps and matchers

Each row runs one step, or a short sequence, with no `defaults` unless it
says otherwise.

| Steps | At | Result |
|---|---|---|
| `expect "sent to"` | `sent  To Ann` | matches `sent  To` |
| `expect "paid"` | `paidup` | fails: not at a word end |
| `find "ref" within 2 words` | `paid. Your ref: X1` | fails: `ref` is the third word |
| `capture n = text until "on"` | `Ann Mary on 2/10/26` | `n` = `Ann Mary`; cursor before `on` |
| `optional` + `capture p = phone` | `Ann on 2/10/26` | `p` is `none`; cursor unchanged |
| `capture a = money(currency "KES")` | `Ksh1,500.5` | 150050 KES |
| `capture a = money(currency "USD")` | `$1,50.00` | fails: group marks must separate groups of three |
| `capture a = money` | `$12.50` | fails: `$` stands for more than one currency and no currency is set |
| `capture a = money(currency "USD")` | `$12.50` | 1250 USD |
| `capture a = money(format "1.234,56")` | `1.234,56 €` | 123456 EUR |
| `capture a = money(format "1,23,456.78")` | `₹1,23,456.78` | 12345678 INR |
| `capture a = money(signed, currency "USD")` | `(25.00)` | -2500 USD |
| `capture d = date` | `31/2/27` | fails: there's no 31 February |
| `capture d = date` | `2026-10-03` | 3 October 2026 (four digits first: year-first) |
| `capture d = date` | `Fri, 3rd Oct 2026` | 3 October 2026 |
| `capture t = time` | `12:05 AM` | 00:05 |
| `capture t = time(zone)` | `14:05 GMT+3` | 14:05+03:00 |
| `capture p = phone` | `+1 (555) 010-9999` | `+15550109999` |
| `capture p = phone` | `0700000002` | fails: national numbers need `country` |
| `check words(n) 1..6` with `n` = `none` | | fails |
| `capture /(?<c>[A-Z0-9]{10}) (?<w>\w+)/` | `UJ00000001 Confirmed.` | `c` = `UJ00000001`, `w` = `Confirmed` |
| `capture /(?<c>X)?(?<d>\d+)/` | `42` | `c` is `none`, `d` = `42` |
| `find /(?<=ref:\s?)\w+/i` | `paid. Your Ref: FT26ABC` | moves past `FT26ABC` |
| `let a = asMoney("€1.234,50")` with `numbers "1.234,56"` | | 123450 EUR |
| `let a = asMoney("about 1500")` | | `none` |
| a recipe with `/(a+)+b/` | | doesn't compile: nested unbounded quantifier at `(a+)+` |
| a recipe with `/.*.*=/` | | doesn't compile: unbounded quantifiers that can match the same text at `.*.*` |
| a recipe with `/(\d\|\w)+/` | | doesn't compile: overlapping alternatives at `(\d\|\w)+` |

### 20.6 A bank's confirmation, stacked on a wallet's

A wallet's own recipe reads "Ksh550.00 sent to Lakeside Bank for account
…" as a payment to the bank. The bank's confirmation names the person paid
and quotes the wallet's reference, so it stacks on the wallet's reading.

```
language 2

defaults
  currency "KES"
  timezone "Africa/Nairobi"
  dates day-first

recipe paybill_payment
  when contains "sent to" and contains "has been received"
  capture amount = money
  expect "sent to lakeside account"
  capture person = text until number
  skip word
  expect "has been received on"
  capture day = date
  expect "at"
  capture clock = time(12h)
  optional
    find "M-PESA Ref"
    capture ref = code(length 10, caps)
  output
    type = "debit"
    amount = amount
    occurredAt = datetime(day, clock)
    payee = name(person)
    note = "Via Lakeside Bank Paybill"
  stacks on mobile-money send-to-paybill
    base.sourceId = ref
    base.amount = amount
    base.payee contains "Lakeside"
```

| Message | Result |
|---|---|
| `Ksh 550.00 sent to Lakeside account JOHN DOE 7000001 has been received on 07/11/2026 at 11:43 AM. M-PESA Ref UK00000002` | `match`: debit, 55000 KES, payee `John Doe`, occurredAt `2026-11-07T11:43:00+03:00`; stacks on `mobile-money` `send-to-paybill`: sourceId = `UK00000002`, amount = 55000 KES, payee contains `Lakeside` |
| `Ksh 550.00 sent to Lakeside account JOHN DOE 7000001 has been received on 07/11/2026 at 11:43 AM.` | `match`: debit, 55000 KES, payee `John Doe`, occurredAt `2026-11-07T11:43:00+03:00`; no stack, since `ref` is `none` |

---

## Appendix A: Aurel's contract

Aurel runs recipes to turn messages into **candidates**: possible
transactions waiting in the user's inbox. This is
the contract it passes when reading a message for a candidate. Fields an
output has beyond these are ignored.

| Field | Type | Required | Limits |
|---|---|---|---|
| `sourceId` | text | No | `maxLength` 100; the source's own reference, for duplicates |
| `type` | text | Yes | `values` `"debit"`, `"credit"` |
| `amount` | money | Yes | `positive` |
| `occurredAt` | datetime | Yes | |
| `payee` | text | No | `maxLength` 100 |
| `note` | text | No | `maxLength` 500 |
| `fee` | money | No | `positive`, `currency` same as `amount` |
| `balanceAfter` | money | No | `currency` same as `amount`; may be negative |

Aurel's currency table is its supported currencies (`CURRENCIES` in `@aurelwallet/plugin-kit`),
with their ISO codes, minor units and local marks.
