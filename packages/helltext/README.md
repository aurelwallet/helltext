# @aurelwallet/helltext

HellText is a small language for reading messages: bank and mobile money
texts, card alerts, receipts. A recipe says what a message looks like, and
HellText reads the amount, the date, the payee and anything else out of it.
This package is the compiler, the formatter and the engine.

- **Easy to write and read.** A recipe reads top to bottom like the
  message it describes, with no regular expressions needed.
- **Built in for money messages.** Matchers read amounts with their
  currency marks, dates day first or month first, 12 and 24 hour times
  and reference codes. Functions like `name`, `datetime`, `replace` and
  `coalesce` tidy what a recipe found.
- **Compiles to JSON.** Compile a recipe file once, then store it, send it
  and read messages with it anywhere.

Learn the language at [aurelwallet.com/docs](https://aurelwallet.com/docs).
The full specification is `SPEC.md`, in this package.

## Install

```sh
npm install @aurelwallet/helltext
```

## Use

```ts
import { compile, formatError, read } from "@aurelwallet/helltext";

const source = `language 2

defaults
  currency "USD"
  dates month-first

recipe card_payment
  when starts with "Card ending" and contains "was used for"
  expect "Card ending"
  skip word
  expect "was used for"
  capture amount = money
  expect "at"
  capture shop = text until " on "
  expect "on"
  capture day = date
  output
    type = "debit"
    amount = amount
    occurredAt = day
    payee = name(shop)
`;

const compiled = compile(source);
if (!compiled.ok) throw new Error(compiled.errors.map(formatError).join("\n"));

const host = {
  currencies: [{ code: "USD", decimals: 2, marks: ["$"] }],
};

const result = read(
  compiled.file,
  "Card ending 4821 was used for $12.50 at CORNER CAFE on 12/03/2026.",
  { host },
);
// { result: "match", recipe: "card_payment", output: { type: "debit",
//   amount: { amount: 1250, currency: "USD" }, occurredAt: "2026-12-03",
//   payee: "Corner Cafe" } }
```

The host lists the currencies a recipe can read, with their symbols.
`read` gives one of four results: `match`, `none` when no recipe is for
the message, `unreadable` when a recipe is for it but couldn't read it,
and `unsupported` when a recipe marked `status coming` is for it.

A compiled file is plain JSON. Store it or send it, then check it with
`load` before you read with it:

```ts
import { load } from "@aurelwallet/helltext";

const json = JSON.stringify(compiled.file);
const loaded = load(JSON.parse(json));
if (!loaded.ok) throw new Error(loaded.reason);
read(loaded.file, message, { host });
```

`format(source)` lays a file out the one HellText way.

## Licence

MIT. Source at [aurelwallet/helltext](https://github.com/aurelwallet/helltext).
