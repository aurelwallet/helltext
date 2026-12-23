import type { CompiledFile } from "@aurelwallet/helltext";

import type { PluginManifest } from "./manifest";
import { abilityOfRecipe } from "./read";

// What publishing a plugin version checks and signs. The publish script, the server and the phone
// all use these, so they agree byte for byte.

// The public halves of the keys that sign published versions
// (AUREL_PLUGIN_SIGNING_KEY on each server): raw Ed25519, base64. The dev
// app runs only what the local server signed, the release app only what
// the live one did, so a dev key can't sign for real users.
export const PLUGIN_PUBLIC_KEYS = {
  dev: "CwerPOvyXXyHtDMibcmbs5qmcrup9hNLAkVH71UkXO0=",
  prod: "+KU0wKsQuFC5Z/nam7tOX5kikOfLIsHZ00YzqWGMZaE=",
} as const;

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

// Orders two versions like 1.2.0 and 1.10.0: negative if a is lower.
export function compareVersions(a: string, b: string): number {
  const [x, y] = [VERSION.exec(a), VERSION.exec(b)];
  if (!x || !y) throw new RangeError(`not a version: ${x ? b : a}`);
  for (let part = 1; part <= 3; part++) {
    const difference = Number(x[part]) - Number(y[part]);
    if (difference !== 0) return difference;
  }
  return 0;
}

// Why a plugin's recipes don't fit its manifest, if they don't: each
// ability needs a recipe, each recipe is `<ability>_v<N>` for one of its
// abilities, and none is `coming`, since a plugin lists only what it reads.
export function checkRecipes(
  manifest: PluginManifest,
  compiled: CompiledFile,
): string[] {
  const problems: string[] = [];
  const abilities = new Set(manifest.abilities.map((a) => a.id));
  const covered = new Set(compiled.recipes.map((r) => abilityOfRecipe(r.name)));
  for (const ability of abilities) {
    if (!covered.has(ability))
      problems.push(`ability ${ability} has no recipe`);
  }
  for (const recipe of compiled.recipes) {
    const ability = abilityOfRecipe(recipe.name);
    if (ability === null) {
      problems.push(
        `recipe ${recipe.name} should be named <ability>_v<N>, like send_to_person_v1`,
      );
    } else if (!abilities.has(ability)) {
      problems.push(`recipe ${recipe.name} isn't one of its abilities`);
    }
    const owner = manifest.abilities.find((a) => a.id === ability);
    if (owner && owner.account === undefined && !recipe.stacksOn) {
      problems.push(
        `recipe ${recipe.name} needs stacks on: ${ability} has no account`,
      );
    }
    if (recipe.status === "coming") {
      problems.push(`recipe ${recipe.name} is coming; list only what it reads`);
    }
  }
  return problems;
}

// JSON with object keys sorted, so the same value always gives the same
// text.
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// The text a version's sha256 is taken of: its manifest and compiled
// recipes. The signature is Ed25519 over that sha256, as lowercase hex.
export function pluginDigest(
  manifest: PluginManifest,
  compiled: CompiledFile,
): string {
  return canonicalJson({ compiled, manifest });
}
