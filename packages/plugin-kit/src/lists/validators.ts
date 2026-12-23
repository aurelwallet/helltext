import { z } from "zod";

import { isCurrencyCode } from "./currencies";
import { dateTime } from "./date-time";
import { MAX_AMOUNT } from "./limits";

export const currencyCode = z
  .string()
  .trim()
  .toUpperCase()
  .refine(isCurrencyCode, "must be a supported currency, like USD or EUR");

// Minor units, always positive: `type` gives the direction.
export const transactionAmount = z
  .number("must be a number")
  .int("must be a whole number of minor units (e.g. cents)")
  .min(1, "must be more than 0")
  .max(MAX_AMOUNT, "is too large");

// ISO 8601 with an offset or Z; a time without one is never guessed.
export const occurredAt = dateTime(
  "must be a date and time with an offset, like 2026-03-31T23:30:00+03:00",
);
