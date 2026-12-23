// SPEC.md section 6: a number format is written as an example number.

export type NumberFormat = {
  group: string | null;
  decimal: string;
  indian: boolean;
};

export const DEFAULT_NUMBER_FORMAT = "1,234.56";

const GROUP_MARKS = new Set([",", ".", " ", "'"]);
const DECIMAL_MARKS = new Set([".", ","]);

const WESTERN = /^1(\D?)234(\D)56$/u;
const INDIAN = /^1(\D)23\1(?:456)(\D)78$/u;

export function parseNumberFormat(example: string): NumberFormat | null {
  const indian = INDIAN.exec(example);
  const match = indian ?? WESTERN.exec(example);
  if (!match) return null;
  const group = match[1] || null;
  const decimal = match[2];
  if (group !== null && !GROUP_MARKS.has(group)) return null;
  if (!DECIMAL_MARKS.has(decimal) || group === decimal) return null;
  return { group, decimal, indian: indian !== null };
}
