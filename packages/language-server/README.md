# @aurelwallet/helltext-language-server

A language server for [HellText](https://www.npmjs.com/package/@aurelwallet/helltext),
the language [Aurel](https://aurelwallet.com)'s plugins read messages with.
It works in any editor that speaks the Language Server Protocol.

- Mistakes marked as you type.
- Help for steps, matchers, options and functions on hover.
- Completion of steps, matchers and their options, functions, defaults,
  output fields and the names a recipe has set.
- Formatting, the one HellText way.
- Warnings when a recipe leaves out a field Aurel needs. Turn them off
  with the `helltext.aurelFields` setting.

## Install

```sh
npm install --global @aurelwallet/helltext-language-server
```

Then have your editor run it for `.hell` files:

```sh
helltext-language-server --stdio
```

The Zed and VS Code extensions in
[aurelwallet/helltext](https://github.com/aurelwallet/helltext) set this up
for you.

## Licence

MIT.
