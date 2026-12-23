import {
  read,
  type CompiledFile,
  type OutputValue,
  type Stack,
} from "@aurelwallet/helltext";

import { AUREL_CONTRACT, AUREL_HOST } from "./aurel";
import { candidateSchema, type Candidate } from "./candidate";
import type { PluginManifest } from "./manifest";

// Reading a message with a plugin's recipes (packages/helltext/SPEC.md), the
// same way on the phone, the server and in the pack script.

export type ReadMessage =
  // One of its kinds of message, read into a candidate; other output
  // fields are ignored.
  | {
      result: "transaction";
      ability: string;
      recipe: string;
      candidate: Candidate;
      // The base it belongs on, when it's a layer.
      stacksOn?: Stack;
    }
  // One of its kinds of message, but couldn't be read: shown, not
  // dropped, so a change in wording shows up straight away.
  | {
      result: "unreadable";
      ability: string | null;
      recipe: string | null;
      reason: string;
    }
  // Not one of its messages.
  | { result: "none" };

// A recipe reads one format of one ability's message: `<ability>_v<N>`,
// with _ for - in the ability, like sent_v1. The ability it belongs to,
// or null if the name doesn't say.
export function abilityOfRecipe(recipe: string): string | null {
  const match = /^([a-z][a-z0-9_]*?)_v[1-9]\d*$/.exec(recipe);
  return match ? match[1].replaceAll("_", "-") : null;
}

// The ability a recipe belongs to: one of the manifest's, when there is a
// manifest (trying recipes before publishing has none).
function abilityOf(
  manifest: PluginManifest | undefined,
  recipe: string | null,
) {
  const id = recipe === null ? null : abilityOfRecipe(recipe);
  if (!manifest) return id;
  return manifest.abilities.some((ability) => ability.id === id) ? id : null;
}

type Money = { amount: number; currency: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_MS = 366 * DAY_MS;

function text(value: OutputValue | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function money(value: OutputValue | undefined): Money | null {
  return typeof value === "object" ? value : null;
}

export function readMessage(
  file: CompiledFile,
  message: string,
  options: { manifest?: PluginManifest; now?: Date } = {},
): ReadMessage {
  const result = read(file, message, {
    host: AUREL_HOST,
    contract: AUREL_CONTRACT,
    now: options.now,
  });
  const { manifest } = options;
  // Plugins have no `coming` recipes, so nothing is unsupported.
  if (result.result === "none" || result.result === "unsupported") {
    return { result: "none" };
  }
  if (result.result === "unreadable") {
    const { failure } = result;
    return {
      result: "unreadable",
      ability: abilityOf(manifest, failure.recipe),
      recipe: failure.recipe,
      reason: failure.message,
    };
  }

  const output = result.output;
  const amount = money(output.amount)!;
  const ability = abilityOf(manifest, result.recipe);
  const fee = money(output.fee)?.amount ?? null;
  const abilityFee = manifest?.abilities.find((a) => a.id === ability)?.fee;
  if (manifest && fee !== null && !abilityFee) {
    return {
      result: "unreadable",
      ability,
      recipe: result.recipe,
      reason: `${result.recipe}, output: fee, but ${ability} has no fee payee`,
    };
  }
  // A transfer leaves `from` and arrives in `to`: on its account, a debit
  // when that's `from`, a credit when it's `to`. A recipe reading the other
  // way would save the transfer backwards.
  const transfer = manifest?.abilities.find((a) => a.id === ability)?.transfer;
  const account = manifest?.abilities.find((a) => a.id === ability)?.account;
  if (transfer && account) {
    const expected = transfer.from === account ? "debit" : "credit";
    if (output.type !== expected) {
      return {
        result: "unreadable",
        ability,
        recipe: result.recipe,
        reason: `${result.recipe}, output: type is ${String(output.type)}, but ${ability} moves money ${expected === "debit" ? "out of" : "into"} ${account}`,
      };
    }
  }
  const parsed = candidateSchema.safeParse({
    sourceId: text(output.sourceId),
    occurredAt: output.occurredAt,
    type: output.type,
    amount: amount.amount,
    currency: amount.currency,
    payee: text(output.payee),
    note: text(output.note),
    fee,
    balanceAfter: money(output.balanceAfter)?.amount ?? null,
    // The account its ability uses (manifest `abilities`).
    account: manifest?.abilities.find((a) => a.id === ability)?.account ?? null,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      result: "unreadable",
      ability,
      recipe: result.recipe,
      reason: `${result.recipe}, output: ${issue.path.join(".")} ${issue.message}`,
    };
  }
  // A message tells of something just before it came: a date far from
  // that is a misread, or a typo in the message.
  const at = Date.parse(parsed.data.occurredAt);
  const came = (options.now ?? new Date()).getTime();
  if (at > came + DAY_MS || at < came - YEAR_MS) {
    return {
      result: "unreadable",
      ability,
      recipe: result.recipe,
      reason: `${result.recipe}, output: occurredAt ${parsed.data.occurredAt} is too far from when the message came`,
    };
  }
  return {
    result: "transaction",
    ability: ability!,
    recipe: result.recipe,
    candidate: parsed.data,
    ...(result.stacksOn && { stacksOn: result.stacksOn }),
  };
}
