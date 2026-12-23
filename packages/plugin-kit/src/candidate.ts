import { z } from "zod";

import { TRANSACTION_TYPES } from "./lists/kinds";
import {
  currencyCode,
  occurredAt,
  transactionAmount,
} from "./lists/validators";

// What a plugin hands over: a possible transaction, waiting in the inbox
// until the user accepts, edits or ignores it.
export const candidateSchema = z.strictObject({
  // The source's own id (M-Pesa's TJ3K4AB2CD, a bank's reference): with
  // the plugin, it keeps the same thing from being imported twice.
  sourceId: z.string().trim().min(1).max(100).nullable(),
  occurredAt,
  type: z.enum(TRANSACTION_TYPES, "must be debit or credit"),
  amount: transactionAmount,
  currency: currencyCode,
  payee: z.string().trim().min(1).max(100).nullable(),
  note: z.string().trim().min(1).max(500).nullable(),
  // What the provider charged for it, in the same currency (M-Pesa's
  // transaction cost). Accepting the candidate adds it as its own expense,
  // paid to the provider.
  fee: transactionAmount.nullable(),
  // The account's balance after it, when the source says.
  balanceAfter: z
    .number()
    .int()
    .min(-Number.MAX_SAFE_INTEGER)
    .max(Number.MAX_SAFE_INTEGER)
    .nullable(),
  // The plugin's account its ability uses (manifest `abilities`); null
  // only when read without a manifest, when trying recipes.
  account: z.string().min(1).max(50).nullable(),
});

export type Candidate = z.infer<typeof candidateSchema>;
