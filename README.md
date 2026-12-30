# HellText

HellText is a small language for reading messages: bank and mobile money
texts, card alerts, receipts. A recipe says what a message looks like, and
HellText reads the amount, the date, the payee and anything else out of it.
Aurel's plugins are written in it.

Learn the language at [aurelwallet.com/docs](https://aurelwallet.com/docs),
and try recipes in the [plugin playground](https://aurelwallet.com/playground).

## A recipe

This recipe reads a card alert:

```hell
language 2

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
```

Given "Card ending 4821 was used for $12.50 at CORNER CAFE on 12/03/2026.",
it reads a debit of 12.50 USD to Corner Cafe on 3 December 2026.

## What's here

| Folder                         | What it is                                                                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/helltext`            | The compiler, the formatter and the engine, with the language's specification (`SPEC.md`). On npm as `@aurelwallet/helltext`.                  |
| `packages/plugin-kit`          | What an Aurel plugin is and how Aurel reads messages with one: the manifest, the contract and the reader. On npm as `@aurelwallet/plugin-kit`. |
| `packages/language-server`     | Mistakes as you type, formatting, hover help and completion, for any editor. On npm as `@aurelwallet/helltext-language-server`.                |
| `editors/tree-sitter-helltext` | A tree-sitter grammar, for colours.                                                                                                            |
| `editors/zed`                  | The Zed extension.                                                                                                                             |
| `editors/vscode`               | The VS Code extension.                                                                                                                         |

## Editors

To install an extension from this repository:

- **Zed:** choose Install Dev Extension in Zed and pick `editors/zed`. Zed
  gets the language server from npm.
- **VS Code:** run `pnpm build`, then `pnpm --filter helltext package`, and
  install `editors/vscode/dist/helltext.vsix` with Install from VSIX.

Any other editor can run `helltext-language-server` from
`@aurelwallet/helltext-language-server`.

## Working on it

You need Node 26 and pnpm. The Zed extension also needs Rust, through
rustup, with the `wasm32-wasip2` target.

```sh
pnpm install
pnpm build
pnpm test
```

## Releasing

Each package has its own version. To release one, raise its version in its
`package.json`, merge that to `main`, then push a tag with the package's
folder name and version:

```sh
git tag plugin-kit@2.1.0
git push origin plugin-kit@2.1.0
```

The tag must be on `main` and match the version. The build is tested,
then staged on npm, and a maintainer approves it there.

## Contributing

Issues and pull requests are welcome. A change to the language goes in
`SPEC.md` with the code. The worked examples in section 20 of the spec run
as tests. Run `pnpm format` before you push.

## Licence

MIT. See `LICENSE`.
