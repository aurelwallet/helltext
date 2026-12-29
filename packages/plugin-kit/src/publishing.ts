import type { CompiledFile } from "@aurelwallet/helltext";

import { isServerPlugin, type PluginManifest } from "./manifest";
import { abilityOfRecipe } from "./read";

// What publishing a plugin version checks. The publish script, the server
// and the phone all use these, so they agree.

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
// An email plugin has none: AI reads its emails.
export function checkRecipes(
  manifest: PluginManifest,
  compiled: CompiledFile,
): string[] {
  if (isServerPlugin(manifest)) {
    return compiled.recipes.length === 0
      ? []
      : ["an email plugin has no recipes: AI reads its emails"];
  }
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
