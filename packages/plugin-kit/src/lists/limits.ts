// The largest amount stored (minor units): balances, totals and sums stay
// exact as JS numbers, and far from Postgres bigint's end.
export const MAX_AMOUNT = 1_000_000_000_000;
