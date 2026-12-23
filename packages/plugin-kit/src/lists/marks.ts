import type { CurrencyCode } from "./currencies";

// Symbols and local abbreviations that stand for a currency in messages, for
// reading them (packages/helltext/SPEC.md, section 3). A mark may stand for
// several currencies, like "$"; a recipe's default or option settles which.
// Currencies without marks here are still read by their ISO code.
export const CURRENCY_MARKS: Partial<Record<CurrencyCode, readonly string[]>> =
  {
    KES: ["Ksh", "Kshs", "KSh"],
    UGX: ["USh", "UGX"],
    TZS: ["TSh", "TZS"],
    RWF: ["FRw", "RWF"],
    NGN: ["₦"],
    GHS: ["GH₵", "₵"],
    ZAR: ["R"],
    USD: ["$", "US$"],
    CAD: ["$", "C$", "CA$"],
    AUD: ["$", "A$", "AU$"],
    NZD: ["$", "NZ$"],
    EUR: ["€"],
    GBP: ["£"],
    INR: ["₹", "Rs"],
    JPY: ["¥"],
    CNY: ["¥", "CN¥"],
    CHF: ["Fr."],
    AED: ["د.إ"],
  };
