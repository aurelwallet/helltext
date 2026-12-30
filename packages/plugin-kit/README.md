# @aurelwallet/plugin-kit

What an [Aurel](https://aurelwallet.com) plugin is, and how Aurel reads
messages with one. Aurel checks and reads plugins with this same code, so
your tools can check a plugin the way Aurel does.

- `manifestSchema` checks a plugin's `plugin.json`.
- `readMessage` reads a message with a plugin's recipes, as Aurel does, and
  gives a transaction Aurel would offer to save.
- `AUREL_HOST` and `AUREL_CONTRACT` are the currencies Aurel gives recipes
  and the fields it needs from them.
- `@aurelwallet/plugin-kit/lists` has the currencies, account types and
  other lists a manifest can use.

Recipes are written in [HellText](https://www.npmjs.com/package/@aurelwallet/helltext).
Learn it at [aurelwallet.com/docs](https://aurelwallet.com/docs).

## Install

```sh
npm install @aurelwallet/plugin-kit @aurelwallet/helltext
```

## Use

```ts
import { compile, formatError } from "@aurelwallet/helltext";
import { readMessage } from "@aurelwallet/plugin-kit";

const source = `language 2

defaults
  currency "USD"
  timezone "-05:00"
  dates month-first

recipe card_payment_v1
  when starts with "Card ending" and contains "was used for"
  expect "Card ending"
  skip word
  expect "was used for"
  capture amount = money
  expect "at"
  capture shop = text until " on "
  expect "on"
  capture day = date
  expect "at"
  capture clock = time(12h)
  output
    type = "debit"
    amount = amount
    occurredAt = datetime(day, clock)
    payee = name(shop)
`;

const compiled = compile(source);
if (!compiled.ok) throw new Error(compiled.errors.map(formatError).join("\n"));

const result = readMessage(
  compiled.file,
  "Card ending 4821 was used for $12.50 at CORNER CAFE on 12/03/2026 at 9:41 AM.",
);
// { result: "transaction", ability: "card-payment", recipe: "card_payment_v1",
//   candidate: { occurredAt: "2026-12-03T09:41:00-05:00", type: "debit",
//   amount: 1250, currency: "USD", payee: "Corner Cafe", ... } }
```

A recipe's name says which ability it reads: `card_payment_v1` is the
first format of the `card-payment` ability. Aurel needs a date and a time
for `occurredAt`, so a recipe that only reads a date gives `unreadable`.
Pass `{ manifest }` as well, and the transaction gets the plugin account
its ability uses.

## Licence

MIT. Source at [aurelwallet/helltext](https://github.com/aurelwallet/helltext).
