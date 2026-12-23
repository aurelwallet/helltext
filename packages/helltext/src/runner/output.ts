import { formatDecimal } from "../decimal";
import type { Value } from "../value";

// SPEC.md section 9: how values are written in an output.

export type OutputValue =
  string | number | boolean | { amount: number; currency: string };

export type Output = Record<string, OutputValue>;

// A recipe's stacks on, its values worked out (section 14.2).
export type Stack = {
  plugin: string;
  ability: string;
  match: { field: string; op: "equals" | "contains"; value: OutputValue }[];
};

const pad = (n: number, size = 2) => String(n).padStart(size, "0");

export function formatOffset(offset: number): string {
  const sign = offset < 0 ? "-" : "+";
  const minutes = Math.abs(offset);
  return `${sign}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function writeValue(value: Value): OutputValue {
  switch (value.type) {
    case "text":
      return value.text;
    case "number":
      return Number(formatDecimal(value.value));
    case "money":
      return { amount: value.minor, currency: value.currency };
    case "date":
      return `${pad(value.year, 4)}-${pad(value.month)}-${pad(value.day)}`;
    case "time": {
      const zone = value.offset === null ? "" : formatOffset(value.offset);
      return `${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}${zone}`;
    }
    case "datetime":
      return `${pad(value.year, 4)}-${pad(value.month)}-${pad(value.day)}T${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}${formatOffset(value.offset)}`;
    case "phone":
      return value.phone;
    case "boolean":
      return value.value;
  }
}
