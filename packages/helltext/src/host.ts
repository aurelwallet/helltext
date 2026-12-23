import { fold } from "./case";

// SPEC.md section 3: what the host supplies.

export type Currency = {
  code: string;
  // Decimal places of the minor unit: 2 for USD, 0 for JPY.
  decimals: number;
  // Symbols and abbreviations that stand for it in text: "$", "Ksh".
  marks: string[];
};

export type Host = { currencies: Currency[] };

export type Mark = {
  folded: string;
  length: number;
  codes: string[];
  // A currency code, as opposed to a symbol or abbreviation.
  isCode: boolean;
};

export type PreparedHost = {
  currencies: Map<string, Currency>;
  // Longest first, so "US$" is tried before "$".
  marks: Mark[];
};

export function prepareHost(host: Host): PreparedHost {
  const currencies = new Map(host.currencies.map((c) => [c.code, c]));
  const marks = new Map<string, Mark>();
  const add = (text: string, code: string, isCode: boolean) => {
    const folded = fold(text);
    const key = `${isCode}:${folded}`;
    const mark = marks.get(key);
    if (mark) {
      if (!mark.codes.includes(code)) mark.codes.push(code);
      return;
    }
    marks.set(key, { folded, length: text.length, codes: [code], isCode });
  };
  for (const currency of host.currencies) {
    add(currency.code, currency.code, true);
    for (const mark of currency.marks) add(mark, currency.code, false);
  }
  const sorted = [...marks.values()].sort(
    (a, b) => b.length - a.length || Number(b.isCode) - Number(a.isCode),
  );
  return { currencies, marks: sorted };
}
