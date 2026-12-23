// Checks on values written in recipes: currencies, zones, names.

const CURRENCY = /^[A-Z]{3}$/;
const OFFSET = /^[+-](\d{2}):(\d{2})$/;

export function isCurrencyCode(text: string): boolean {
  return CURRENCY.test(text);
}

// An offset (`+03:00`) or an IANA time zone name (`Europe/Berlin`).
export function isZone(text: string): boolean {
  const offset = OFFSET.exec(text);
  if (offset) return Number(offset[1]) <= 23 && Number(offset[2]) <= 59;
  if (!/^[A-Za-z]/.test(text)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: text });
    return true;
  } catch {
    return false;
  }
}

export const DATE_ORDERS = ["day-first", "month-first"] as const;
export const CLOCKS = ["12h", "24h", "either"] as const;

// A name list entry: alternatives separated by `/`, each three or more
// letters, with an optional trailing `.` left off. Null if one isn't.
export function nameAlternatives(text: string): string[] | null {
  const names = text.split("/").map((name) => name.trim().replace(/\.$/, ""));
  return names.every((name) => /^\p{L}{3,}$/u.test(name)) ? names : null;
}

// A plugin or ability id in `stacks on`, as in a manifest: `send-to-till`.
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export function isSlug(text: string): boolean {
  return text.length <= 50 && SLUG.test(text);
}
