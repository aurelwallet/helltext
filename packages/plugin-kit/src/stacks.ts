import type { CompiledFile, OutputValue, Stack } from "@aurelwallet/helltext";

import type { Candidate } from "./candidate";

// Reading stacks: a layer's reading laid on its
// base's, the message it says it belongs on.

// The plugins a plugin's recipes stack on, for its listing ("Works with").
export function stacksOnPlugins(compiled: CompiledFile): string[] {
  const plugins = compiled.recipes
    .map((recipe) => recipe.stacksOn?.plugin)
    .filter((plugin): plugin is string => plugin !== undefined);
  return [...new Set(plugins)].sort();
}

// Why a plugin's stacks don't fit, if they don't: each names a plugin
// known here and one of its abilities. `abilities` has every known plugin's
// ability ids, this one's too.
export function checkStacks(
  compiled: CompiledFile,
  abilities: ReadonlyMap<string, readonly string[]>,
): string[] {
  const problems: string[] = [];
  const stacking = compiled.recipes.filter((recipe) => recipe.stacksOn);
  for (const { name, stacksOn } of stacking) {
    const { plugin, ability } = stacksOn!;
    const known = abilities.get(plugin);
    if (!known) {
      problems.push(`recipe ${name} stacks on ${plugin}, which isn't a plugin`);
    } else if (!known.includes(ability)) {
      problems.push(
        `recipe ${name} stacks on ${plugin} ${ability}, which isn't one of its abilities`,
      );
    }
  }
  return problems;
}

export type StackReading = {
  id: string;
  plugin: string;
  ability: string;
  candidate: Candidate;
  // When the message came: a layer goes only on a base that came before
  // it (user's decision, 2026-11-22).
  arrivedAt: string;
  // The user's account its money moves in: null when it isn't one of
  // theirs, or the reading names no account.
  accountId: string | null;
  // What it stacks on, when it's a layer (readMessage's `stacksOn`).
  stacksOn: Stack | null;
  // A base saved already: a layer on it is late.
  saved: boolean;
  // A layer the user took off its base ("Not part of this"): it stacks on
  // nothing.
  standsAlone: boolean;
};

export type StackMatch = {
  baseId: string;
  // How long after the base the layer came, in ms.
  apart: number;
  // The base was saved already: the layer changes nothing, and shows as
  // Already saved.
  late: boolean;
  // Base and layer move money in two of the user's accounts, opposite
  // ways: saved as a transfer between them, not one filled in.
  transfer: boolean;
};

// A base's field as a recipe's output had it (Aurel's contract).
function baseField(
  candidate: Candidate,
  field: string,
): OutputValue | null | undefined {
  const { currency } = candidate;
  switch (field) {
    case "sourceId":
    case "type":
    case "occurredAt":
    case "payee":
    case "note":
      return candidate[field];
    case "amount":
      return { amount: candidate.amount, currency };
    case "fee":
    case "balanceAfter": {
      const amount = candidate[field];
      return amount === null ? null : { amount, currency };
    }
    default:
      return undefined;
  }
}

function equal(a: OutputValue, b: OutputValue): boolean {
  if (typeof a === "object" && typeof b === "object") {
    return a.amount === b.amount && a.currency === b.currency;
  }
  return a === b;
}

// Whether every line of the layer's stack holds for this base.
export function stackHolds(stack: Stack, base: Candidate): boolean {
  return stack.match.every(({ field, op, value }) => {
    const found = baseField(base, field);
    if (found === null || found === undefined) return false;
    if (op === "equals") return equal(found, value);
    return (
      typeof found === "string" &&
      typeof value === "string" &&
      found.toLowerCase().includes(value.toLowerCase())
    );
  });
}

// How far apart a layer and its base may be, either way: senders' clocks
// differ, so a layer can be stamped before its base. Its lines (the
// reference, the amount) say they belong together.
export const STACK_WINDOW_MS = 60 * 60_000;

// For each layer, the base it goes on. A base is a reading of the plugin
// and ability the layer names, at most `within(layer)` ms before or after
// it, with every line holding; a reading that's a layer itself is never
// one. One for one: layers take their base in the order they came, the
// closest still free. Layers missing from the result stand alone.
export function stackReadings(
  readings: readonly StackReading[],
  within: (layer: StackReading) => number,
): Map<string, StackMatch> {
  const result = new Map<string, StackMatch>();
  const taken = new Set<string>();
  const timed = readings
    .map((reading) => ({ reading, at: Date.parse(reading.arrivedAt) }))
    .filter(({ at }) => !Number.isNaN(at))
    .sort((a, b) => a.at - b.at || compare(a.reading.id, b.reading.id));
  const bases = timed.filter(({ reading }) => !reading.stacksOn);

  for (const { reading: layer, at } of timed) {
    const stack = layer.stacksOn;
    if (!stack || layer.standsAlone) continue;
    const limit = within(layer);
    let best: { base: StackReading; apart: number } | null = null;
    for (const { reading: base, at: baseAt } of bases) {
      const apart = Math.abs(at - baseAt);
      if (
        taken.has(base.id) ||
        base.id === layer.id ||
        base.plugin !== stack.plugin ||
        base.ability !== stack.ability ||
        apart > limit ||
        !stackHolds(stack, base.candidate)
      ) {
        continue;
      }
      if (
        !best ||
        apart < best.apart ||
        (apart === best.apart && compare(base.id, best.base.id) < 0)
      ) {
        best = { base, apart };
      }
    }
    if (!best) continue;
    const { base, apart } = best;
    taken.add(base.id);
    result.set(layer.id, {
      baseId: base.id,
      apart,
      late: base.saved,
      transfer:
        base.accountId !== null &&
        layer.accountId !== null &&
        base.accountId !== layer.accountId &&
        base.candidate.type !== layer.candidate.type,
    });
  }
  return result;
}

// A base with its layer laid on: every field the layer's output set
// replaces the base's. The base keeps its own source id and account, and
// its balance, which is about its account.
export function stackedCandidate(base: Candidate, layer: Candidate): Candidate {
  const sameCurrency = layer.currency === base.currency;
  return {
    ...base,
    type: layer.type,
    amount: layer.amount,
    currency: layer.currency,
    occurredAt: layer.occurredAt,
    payee: layer.payee ?? base.payee,
    note: layer.note ?? base.note,
    fee: layer.fee ?? (sameCurrency ? base.fee : null),
    balanceAfter: sameCurrency ? base.balanceAfter : null,
  };
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
