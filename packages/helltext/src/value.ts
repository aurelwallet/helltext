import type { Decimal } from "./decimal";

// SPEC.md section 9: the values recipes work with.

export type CalendarDate = { year: number; month: number; day: number };

export type Value =
  | { type: "text"; text: string }
  | { type: "number"; value: Decimal }
  | { type: "money"; minor: number; currency: string }
  | ({ type: "date" } & CalendarDate)
  | {
      type: "time";
      hour: number;
      minute: number;
      second: number;
      // Minutes east of UTC, when the time had a zone.
      offset: number | null;
    }
  | ({ type: "datetime" } & CalendarDate & {
        hour: number;
        minute: number;
        second: number;
        offset: number;
      })
  | { type: "phone"; phone: string }
  | { type: "boolean"; value: boolean };

export type ValueType = Value["type"];

export function text(value: string): Value {
  return { type: "text", text: value };
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function daysInMonth(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return month === 2 && leap ? 29 : MONTH_DAYS[month - 1];
}

export function isDate(year: number, month: number, day: number): boolean {
  return (
    month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
  );
}
