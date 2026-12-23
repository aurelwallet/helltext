# HellText

HellText is a small language for reading messages: bank and mobile money
texts, card alerts, receipts. A recipe says what a message looks like, and
HellText reads the amount, the date, the payee and anything else out of it.
Aurel's plugins are written in it.

Learn the language at [aurelwallet.com/docs](https://aurelwallet.com/docs),
and try recipes in the [plugin playground](https://aurelwallet.com/playground).

## What's here

| Folder                         | What it is                                                                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/helltext`            | The compiler, the formatter and the engine, with the language's specification (`SPEC.md`). On npm as `@aurelwallet/helltext`.                  |
| `packages/plugin-kit`          | What an Aurel plugin is and how Aurel reads messages with one: the manifest, the contract and the reader. On npm as `@aurelwallet/plugin-kit`. |
| `packages/language-server`     | Mistakes as you type, formatting, hover help and completion, for any editor. On npm as `@aurelwallet/helltext-language-server`.                |
| `editors/tree-sitter-helltext` | A tree-sitter grammar, for colours.                                                                                                            |
| `editors/zed`                  | The Zed extension.                                                                                                                             |
| `editors/vscode`               | The VS Code extension.                                                                                                                         |

## Working on it

You need Node 26 and pnpm. The Zed extension also needs Rust, through
rustup, with the `wasm32-wasip2` target.

```sh
pnpm install
pnpm build
pnpm test
```

## Licence

MIT. See `LICENSE`.
