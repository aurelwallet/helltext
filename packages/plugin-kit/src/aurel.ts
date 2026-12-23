import type { Contract, ContractWarning, Host } from "@aurelwallet/helltext";

import { CURRENCIES, type CurrencyCode } from "./lists/currencies";
import { CURRENCY_MARKS } from "./lists/marks";

// What Aurel gives recipes, and needs from them (packages/helltext/SPEC.md,
// Appendix A). Its own entry point, without zod, so the website's playground
// can use it.

// Every currency Aurel supports, with its marks (Appendix A).
export const AUREL_HOST: Host = {
  currencies: Object.entries(CURRENCIES).map(([code, { decimals }]) => ({
    code,
    decimals,
    marks: [...(CURRENCY_MARKS[code as CurrencyCode] ?? [])],
  })),
};

// What a recipe's output must have to become a candidate (Appendix A).
export const AUREL_CONTRACT: Contract = [
  { name: "sourceId", type: "text", maxLength: 100 },
  { name: "type", type: "text", required: true, values: ["debit", "credit"] },
  { name: "amount", type: "money", required: true, positive: true },
  { name: "occurredAt", type: "datetime", required: true },
  { name: "payee", type: "text", maxLength: 100 },
  { name: "note", type: "text", maxLength: 500 },
  {
    name: "fee",
    type: "money",
    positive: true,
    currency: { sameAs: "amount" },
  },
  { name: "balanceAfter", type: "money", currency: { sameAs: "amount" } },
];

const KINDS: Record<ContractWarning["needs"], string> = {
  text: "text",
  number: "a number",
  money: "money",
  date: "a date",
  time: "a time",
  datetime: "a date and time",
  phone: "a phone number",
  boolean: "true or false",
  any: "a value",
};

// A checkAhead warning in words, for the playground and the editors.
export function aurelWarning({ field, needs, found }: ContractWarning): string {
  const name = `"${field}"`;
  if (found === null)
    return `Aurel needs ${name}, but this recipe never sets it.`;
  if (found.length === 0)
    return `Aurel needs ${name} to be ${KINDS[needs]}, but this value can never be ${KINDS[needs]}.`;
  const gives = found.map((kind) => KINDS[kind]).join(" or ");
  return `Aurel needs ${name} to be ${KINDS[needs]}, but this value is ${gives}.`;
}
