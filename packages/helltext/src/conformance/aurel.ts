import type { CompiledFile } from "../compiled";
import type { Contract, ContractField } from "../runner/contract";
import { read, type Result } from "../runner/run";
import { TEST_HOST } from "../testing/host";
import { code, codes, part } from "./spec";

// Aurel's contract, read from the table in Appendix A.
export function aurelContract(): Contract {
  return part("## Appendix A").rows.map(([name, type, required, limits]) => {
    const field: ContractField = {
      name: code(name),
      type: type as ContractField["type"],
      required: required === "Yes",
    };
    const maxLength = /`maxLength` (\d+)/.exec(limits);
    if (maxLength) field.maxLength = Number(maxLength[1]);
    if (limits.includes("`cut`")) field.cut = true;
    if (limits.includes("`positive`")) field.positive = true;
    if (limits.includes("`values`")) {
      field.values = codes(limits)
        .slice(1)
        .map((value) => JSON.parse(value) as string);
    }
    const same = /`currency` same as `(\w+)`/.exec(limits);
    if (same) field.currency = { sameAs: same[1] };
    return field;
  });
}

// Reads a message as section 20 says: the test host, Aurel's contract.
export function readExample(file: CompiledFile, message: string): Result {
  return read(file, message, { host: TEST_HOST, contract: aurelContract() });
}

// "125000 USD" in a cell, as written in an output.
export function moneyIn(
  cell: string,
  label = "",
): { amount: number; currency: string } {
  const found = new RegExp(`${label}\\s*(-?\\d+) ([A-Z]{3})`).exec(cell);
  if (!found) throw new Error(`no money after "${label}" in ${cell}`);
  return { amount: Number(found[1]), currency: found[2] };
}

// The code span right after a label: occurredAt `2026-…`.
export function after(cell: string, label: string): string {
  const found = new RegExp(`${label} \`([^\`]*)\``).exec(cell);
  if (!found) throw new Error(`no ${label} in ${cell}`);
  return found[1];
}

// A result cell like "`match`: debit, 125000 USD, payee `…`, occurredAt `…`".
export function matchIn(cell: string) {
  const type = /^`match`: (debit|credit),/.exec(cell);
  if (!type) throw new Error(`not a match: ${cell}`);
  return {
    type: type[1],
    amount: moneyIn(cell),
    payee: after(cell, "payee"),
    occurredAt: after(cell, "occurredAt"),
  };
}

// The name of the file's first recipe.
export function recipeName(source: string): string {
  return /^recipe (\w+)$/m.exec(source)![1];
}
