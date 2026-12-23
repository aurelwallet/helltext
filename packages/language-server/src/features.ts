import { AUREL_CONTRACT } from "@aurelwallet/plugin-kit/aurel";
import {
  CompletionItemKind,
  MarkupKind,
  type CompletionItem,
  type Hover,
} from "vscode-languageserver";

import { defines, namesBefore, spotAt, wordAt, type Spot } from "./context";
import {
  DEFAULTS,
  FUNCTIONS,
  KEYWORDS,
  markdown,
  MATCHERS,
  STEPS,
  type Help,
  type Option,
} from "./help";

const TOP = ["language", "defaults", "define", "recipe"];
const BODY = ["when", "status", "output", "stacks", "or"];
const VALUES = ["none", "true", "false", "message"];

const own = <T>(record: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

const docs = (help: Help | Option) =>
  "docs" in help ? markdown(help, help.docs) : markdown(help);

function helpFor(
  spot: Spot,
  word: string,
  called: boolean,
): Help | Option | undefined {
  switch (spot.kind) {
    case "head":
      if (spot.block === "defaults") return own(DEFAULTS, word);
      if (spot.block === "body") return own(STEPS, word) ?? own(KEYWORDS, word);
      return own(KEYWORDS, word);
    case "matcher":
      return own(MATCHERS, word) ?? own(KEYWORDS, word);
    case "option": {
      const matcher = own(MATCHERS, spot.matcher);
      return matcher ? own(matcher.options, word) : own(MATCHERS, word);
    }
    case "value":
      return called ? own(FUNCTIONS, word) : own(KEYWORDS, word);
    default:
      return own(KEYWORDS, word);
  }
}

// Lines and characters count from 0.
export function hover(
  source: string,
  line: number,
  character: number,
): Hover | null {
  const lines = source.split(/\r?\n/);
  const text = lines[line];
  if (text === undefined) return null;
  const found = wordAt(text, character);
  if (!found) return null;
  const spot = spotAt(lines, line, found.start);
  const called = text[found.end] === "(";
  const help = helpFor(spot, found.word, called);
  if (!help) return null;
  return {
    contents: { kind: MarkupKind.Markdown, value: docs(help) },
    range: {
      start: { line, character: found.start },
      end: { line, character: found.end },
    },
  };
}

function items(
  entries: Record<string, Help | Option>,
  kind: CompletionItemKind,
): CompletionItem[] {
  return Object.entries(entries).map(([label, help]) => ({
    label,
    kind,
    detail: help.usage.split("\n")[0],
    documentation: { kind: MarkupKind.Markdown, value: docs(help) },
  }));
}

const pick = (from: Record<string, Help>, names: string[]) =>
  Object.fromEntries(names.map((name) => [name, from[name]]));

export function complete(
  source: string,
  line: number,
  character: number,
): CompletionItem[] {
  const lines = source.split(/\r?\n/);
  if (lines[line] === undefined) return [];
  const spot = spotAt(lines, line, character);
  switch (spot.kind) {
    case "head":
      switch (spot.block) {
        case "top":
          return items(pick(KEYWORDS, TOP), CompletionItemKind.Keyword);
        case "defaults":
          return items(DEFAULTS, CompletionItemKind.Property);
        case "body":
          return [
            ...items(STEPS, CompletionItemKind.Keyword),
            ...items(pick(KEYWORDS, BODY), CompletionItemKind.Keyword),
          ];
        case "output":
          return AUREL_CONTRACT.map((field) => ({
            label: field.name,
            kind: CompletionItemKind.Field,
            detail: `${field.type}${field.required ? ", required" : ""}`,
          }));
        case "stack":
          return [{ label: "base", kind: CompletionItemKind.Keyword }];
      }
      return [];
    case "matcher":
      return [
        ...items(MATCHERS, CompletionItemKind.Function),
        ...items(pick(KEYWORDS, ["text", "end"]), CompletionItemKind.Keyword),
      ];
    case "option":
      return items(
        own(MATCHERS, spot.matcher)?.options ?? {},
        CompletionItemKind.Property,
      );
    case "value":
      return [
        ...items(FUNCTIONS, CompletionItemKind.Function),
        ...namesBefore(lines, line).map((label) => ({
          label,
          kind: CompletionItemKind.Variable,
        })),
        ...VALUES.map((label) => ({
          label,
          kind: CompletionItemKind.Constant,
        })),
      ];
    case "define":
      return defines(lines).map((label) => ({
        label,
        kind: CompletionItemKind.Module,
      }));
    default:
      return [];
  }
}
