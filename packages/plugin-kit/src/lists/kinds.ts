// Every kind of account. core's account_type enum is built from this list, so
// adding one needs a migration there.
export const ACCOUNT_TYPES = [
  "general",
  "cash",
  "bank",
  "checking",
  "debit_card",
  "savings",
  "mobile_money",
  "credit_card",
  "overdraft",
  "loan",
  "mortgage",
  "investment",
  "insurance",
  "bonus",
  "other",
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

// core's enums are built from these lists too.

// Money out or in. The amount is always positive.
export const TRANSACTION_TYPES = ["debit", "credit"] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const PAYMENT_TYPES = [
  "cash",
  "debit_card",
  "credit_card",
  "bank_transfer",
  "mobile_money",
  "cheque",
  "voucher",
  "web_payment",
  "other",
] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];
