// Exact decimal numbers: `units` divided by 10 to the power `scale`.
export type Decimal = { units: bigint; scale: number };

export function decimal(
  whole: string,
  fraction: string,
  negative: boolean,
): Decimal {
  const units = BigInt(`${whole}${fraction}`);
  return { units: negative ? -units : units, scale: fraction.length };
}

// JavaScript writes very small and very large numbers with an exponent
// (1e-7, 1e+21): read those too.
export function fromNumber(value: number): Decimal {
  const text = String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) throw new RangeError(`can't read ${text} as a decimal`);
  const [, sign, whole, fraction = "", exponent = "0"] = match;
  const scale = fraction.length - Number(exponent);
  const digits = `${whole}${fraction}`;
  const units = BigInt(scale < 0 ? digits + "0".repeat(-scale) : digits);
  return {
    units: sign === "-" ? -units : units,
    scale: Math.max(0, scale),
  };
}

function scaled(value: Decimal, scale: number): bigint {
  return value.units * 10n ** BigInt(scale - value.scale);
}

export function compare(a: Decimal, b: Decimal): -1 | 0 | 1 {
  const scale = Math.max(a.scale, b.scale);
  const x = scaled(a, scale);
  const y = scaled(b, scale);
  return x < y ? -1 : x > y ? 1 : 0;
}

// A bank writes "JPY 500.00" for a currency with no cents. Past two places it
// isn't that: "JPY 1.000" could be a thousand.
const MOST_ZERO_PLACES = 2;

// The value in minor units with `decimals` places, or null if it has more,
// other than zeros as above.
export function toMinor(value: Decimal, decimals: number): bigint | null {
  if (value.scale <= decimals) return scaled(value, decimals);
  if (value.scale > MOST_ZERO_PLACES) return null;
  const extra = 10n ** BigInt(value.scale - decimals);
  return value.units % extra === 0n ? value.units / extra : null;
}

export function formatDecimal(value: Decimal): string {
  const negative = value.units < 0n;
  const digits = (negative ? -value.units : value.units)
    .toString()
    .padStart(value.scale + 1, "0");
  const whole = digits.slice(0, digits.length - value.scale);
  const fraction = digits.slice(digits.length - value.scale);
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

function aligned(a: Decimal, b: Decimal): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  return [scaled(a, scale), scaled(b, scale), scale];
}

export function add(a: Decimal, b: Decimal): Decimal {
  const [x, y, scale] = aligned(a, b);
  return { units: x + y, scale };
}

export function subtract(a: Decimal, b: Decimal): Decimal {
  const [x, y, scale] = aligned(a, b);
  return { units: x - y, scale };
}

export function multiply(a: Decimal, b: Decimal): Decimal {
  return { units: a.units * b.units, scale: a.scale + b.scale };
}

export function negate(a: Decimal): Decimal {
  return { units: -a.units, scale: a.scale };
}

// To `scale` places, rounding half away from zero.
export function round(value: Decimal, scale: number): bigint {
  if (value.scale <= scale) return scaled(value, scale);
  const divisor = 10n ** BigInt(value.scale - scale);
  const negative = value.units < 0n;
  const units = negative ? -value.units : value.units;
  const rounded = (units + divisor / 2n) / divisor;
  return negative ? -rounded : rounded;
}
