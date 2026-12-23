import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { read, valueOf } from "../testing/host";
import { daysInMonth } from "../value";
import { ENGLISH_MONTHS } from "./date";

const dateOf = (
  source: string,
  message: string,
  options?: Parameters<typeof valueOf>[2],
) => {
  const value = valueOf(source, message, options);
  if (value?.type !== "date") return value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.year}-${pad(value.month)}-${pad(value.day)}`;
};

const timeOf = (source: string, message: string, defaults?: string[]) => {
  const value = valueOf(source, message, { defaults });
  if (value?.type !== "time") return value;
  const pad = (n: number) => String(n).padStart(2, "0");
  const zone =
    value.offset === null
      ? ""
      : `${value.offset < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(value.offset) / 60))}:${pad(Math.abs(value.offset) % 60)}`;
  return `${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}${zone}`;
};

const GERMAN = [
  'months "jan/januar" "feb/februar" "mär/märz" "apr/april" "mai" "jun/juni" "jul/juli" "aug/august" "sep/september" "okt/oktober" "nov/november" "dez/dezember"',
];

describe("date (12.5)", () => {
  it.each([
    ["2/10/26", "2026-10-02"],
    ["02/10/2026", "2026-10-02"],
    ["3/10/26", "2026-10-03"],
    ["03.10.2026", "2026-10-03"],
    ["03-10-2026", "2026-10-03"],
    ["3 10 2026", "2026-10-03"],
    ["2026-10-03", "2026-10-03"],
    ["2026/10/03", "2026-10-03"],
    ["3 Oct 2026", "2026-10-03"],
    ["03-Oct-2026", "2026-10-03"],
    ["3rd October 2026", "2026-10-03"],
    ["Oct 3, 2026", "2026-10-03"],
    ["October 3rd 2026", "2026-10-03"],
    ["Fri, 3 Oct 2026", "2026-10-03"],
    ["Fri, 3rd Oct 2026", "2026-10-03"],
    ["friday 3 oct 2026", "2026-10-03"],
    ["Sept 30 2026", "2026-09-30"],
    ["29/2/28", "2028-02-29"],
  ])("reads %s", (message, date) => {
    expect(dateOf("date", message)).toBe(date);
  });

  it("follows the dates default and the order option", () => {
    expect(dateOf("date", "10/3/26", { defaults: ["dates month-first"] })).toBe(
      "2026-10-03",
    );
    expect(dateOf("date(order month-first)", "10/3/26")).toBe("2026-10-03");
    expect(
      dateOf("date(order day-first)", "10/3/26", {
        defaults: ["dates month-first"],
      }),
    ).toBe("2026-03-10");
    expect(
      dateOf("date", "2026-10-03", { defaults: ["dates month-first"] }),
    ).toBe("2026-10-03");
  });

  it("reads month and weekday names from the defaults", () => {
    expect(dateOf("date", "3. Okt. 2026", { defaults: GERMAN })).toBe(
      "2026-10-03",
    );
    expect(dateOf("date", "3. Oktober 2026", { defaults: GERMAN })).toBe(
      "2026-10-03",
    );
    expect(dateOf("date", "1 März 2026", { defaults: GERMAN })).toBe(
      "2026-03-01",
    );
    expect(read("date", "3 Oct 2026", { defaults: GERMAN })).toBeNull();
    const weekdays = [
      ...GERMAN,
      'weekdays "mon/montag" "die/dienstag" "mit/mittwoch" "don/donnerstag" "fre/freitag" "sam/samstag" "son/sonntag"',
    ];
    expect(
      dateOf("date", "Freitag, 3. Okt. 2026", { defaults: weekdays }),
    ).toBe("2026-10-03");
    expect(
      read("date", "Fr., 3. Okt. 2026", { defaults: weekdays }),
    ).toBeNull();
  });

  it("needs three letters of a name", () => {
    expect(read("date", "3 Oc 2026")).toBeNull();
    expect(read("date", "3 Octo 2026")).not.toBeNull();
    expect(read("date", "3 Octobers 2026")).toBeNull();
  });

  it("reads two-digit years from the pivot", () => {
    expect(dateOf("date", "1/1/69", { defaults: ["pivot 1970"] })).toBe(
      "2069-01-01",
    );
    expect(dateOf("date", "1/1/70", { defaults: ["pivot 1970"] })).toBe(
      "1970-01-01",
    );
    expect(dateOf("date", "1/1/99")).toBe("2099-01-01");
  });

  it("refuses days that don't exist", () => {
    // 20.5: 31/2/27 fails.
    expect(read("date", "31/2/27")).toBeNull();
    expect(read("date", "29/2/27")).toBeNull();
    expect(read("date", "1/13/26")).toBeNull();
    expect(read("date", "0/1/26")).toBeNull();
  });

  it("refuses broken layouts", () => {
    expect(read("date", "2/10-26")).toBeNull();
    expect(read("date", "2/10/2026x")?.rest).toBe("x");
    expect(read("date", "2/10/202")).toBeNull();
    expect(read("date", "123/10/26")).toBeNull();
    expect(read("date", "2/100/26")).toBeNull();
    expect(read("date", "2026-10")).toBeNull();
    expect(read("date", "3x Oct 2026")).toBeNull();
    expect(read("date", "3_Oct")).toBeNull();
    expect(read("date", "Oct_3")).toBeNull();
    expect(read("date", "Oct x")).toBeNull();
    expect(read("date", "Fri,3 Oct 2026")).toBeNull();
    expect(read("date", "2/10")).toBeNull();
    expect(read("date", "3 Oct")).toBeNull();
  });

  it("takes the closest year not after today when the year is optional", () => {
    const today = { year: 2026, month: 10, day: 3 };
    expect(dateOf("date(year optional)", "2/10 at", { today })).toBe(
      "2026-10-02",
    );
    expect(dateOf("date(year optional)", "3/10", { today })).toBe("2026-10-03");
    expect(dateOf("date(year optional)", "4/10", { today })).toBe("2025-10-04");
    expect(dateOf("date(year optional)", "3 Nov", { today })).toBe(
      "2025-11-03",
    );
    expect(dateOf("date(year optional)", "Oct 1", { today })).toBe(
      "2026-10-01",
    );
    expect(dateOf("date(year optional)", "2/10/24", { today })).toBe(
      "2024-10-02",
    );
    expect(read("date(year optional)", "2/10/2")).toBeNull();
    expect(read("date(year optional)", "2/10")).toBeNull();
    expect(
      read("date(year optional)", "29/2", {
        today: { year: 2027, month: 1, day: 1 },
      }),
    ).toBeNull();
  });

  it("reads back any date, in every layout", () => {
    const date = fc
      .record({
        year: fc.integer({ min: 1970, max: 2069 }),
        month: fc.integer({ min: 1, max: 12 }),
        day: fc.integer({ min: 1, max: 31 }),
      })
      .filter((d) => d.day <= daysInMonth(d.year, d.month));
    const layouts = fc.constantFrom(
      (y: number, m: number, d: number) => `${d}/${m}/${y}`,
      (y: number, m: number, d: number) =>
        `${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}.${String(y % 100).padStart(2, "0")}`,
      (y: number, m: number, d: number) =>
        `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      (y: number, m: number, d: number) =>
        `${d} ${ENGLISH_MONTHS[m - 1][0].slice(0, 3)} ${y}`,
      (y: number, m: number, d: number) =>
        `${ENGLISH_MONTHS[m - 1][0]} ${d}, ${y}`,
    );
    fc.assert(
      fc.property(date, layouts, ({ year, month, day }, layout) => {
        const value = valueOf("date", `${layout(year, month, day)} at`, {
          defaults: ["pivot 1970"],
        });
        expect(value).toEqual({ type: "date", year, month, day });
      }),
    );
  });
});

describe("time (12.6)", () => {
  it.each([
    ["8:14 PM", "20:14:00"],
    ["8:14PM", "20:14:00"],
    ["8:14 p.m.", "20:14:00"],
    ["8:14 pm.", "20:14:00"],
    ["12:05 AM", "00:05:00"],
    ["12:30 PM", "12:30:00"],
    ["1:02:03 am", "01:02:03"],
    ["20:14", "20:14:00"],
    ["0:00", "00:00:00"],
    ["23:59:59", "23:59:59"],
  ])("reads %s", (message, time) => {
    expect(timeOf("time", message)).toBe(time);
  });

  it("needs an AM or PM word for 12h, and reads none for 24h", () => {
    // 20.1: time(12h) fails on 20:14.
    expect(read("time(12h)", "20:14. New")).toBeNull();
    expect(timeOf("time(12h)", "8:14 PM")).toBe("20:14:00");
    expect(read("time(12h)", "13:00 PM")).toBeNull();
    expect(read("time(12h)", "0:30 AM")).toBeNull();
    expect(read("time(24h)", "8:14 PM")?.rest).toBe(" PM");
    expect(read("time(24h)", "24:00")).toBeNull();
    expect(read("time", "13:00 PM")).toBeNull();
  });

  it("reads compact 24-hour times", () => {
    expect(timeOf("time(24h, compact)", "1405")).toBe("14:05:00");
    expect(timeOf("time(24h, compact)", "14:05")).toBe("14:05:00");
    expect(read("time(24h, compact)", "2405")).toBeNull();
    expect(read("time(24h)", "1405")).toBeNull();
    expect(read("time(24h, compact)", "14055")).toBeNull();
  });

  it("refuses broken times", () => {
    expect(read("time", "8:1")).toBeNull();
    expect(read("time", "8:145")).toBeNull();
    expect(read("time", "8:60")).toBeNull();
    expect(read("time", "8:14:6")).toBeNull();
    expect(read("time", "8:14:60")).toBeNull();
    expect(read("time", "123:00")).toBeNull();
    expect(read("time", "8.14")).toBeNull();
    expect(read("time", "8:14 pmx")?.rest).toBe(" pmx");
  });

  it("reads the meridiem default", () => {
    const german = ['meridiem "vorm." "nachm."'];
    expect(timeOf("time", "2:05 nachm.", german)).toBe("14:05:00");
    expect(read("time(12h)", "2:05 PM", { defaults: german })).toBeNull();
  });

  it.each([
    ["14:05 GMT+3", "14:05:00+03:00"],
    ["14:05 UTC", "14:05:00+00:00"],
    ["14:05Z", "14:05:00+00:00"],
    ["14:05 +03:00", "14:05:00+03:00"],
    ["14:05 +0300", "14:05:00+03:00"],
    ["14:05 -05:30", "14:05:00-05:30"],
    ["14:05 gmt-05", "14:05:00-05:00"],
    ["2:05 PM UTC+1", "14:05:00+01:00"],
  ])("reads the zone in %s", (message, time) => {
    expect(timeOf("time(zone)", message)).toBe(time);
  });

  it("leaves zones it can't read", () => {
    expect(read("time(zone)", "14:05 +3")?.rest).toBe(" +3");
    expect(read("time(zone)", "14:05 GMT+24")?.rest).toBe(" GMT+24");
    expect(read("time(zone)", "14:05 Zulu")?.rest).toBe(" Zulu");
    expect(read("time(zone)", "14:05 GMTX")?.rest).toBe(" GMTX");
    expect(read("time(zone)", "14:05 +03:00x")?.rest).toBe(" +03:00x");
    expect(read("time(zone)", "14:05 at")?.rest).toBe(" at");
    expect(timeOf("time", "14:05 UTC")).toBe("14:05:00");
  });

  it("reads back any time, 12- or 24-hour", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 23 }),
        fc.integer({ min: 0, max: 59 }),
        fc.boolean(),
        (hour, minute, twelve) => {
          const mm = String(minute).padStart(2, "0");
          const message = twelve
            ? `${hour % 12 || 12}:${mm} ${hour < 12 ? "AM" : "PM"}`
            : `${hour}:${mm}`;
          expect(valueOf("time", `${message} next`)).toEqual({
            type: "time",
            hour,
            minute,
            second: 0,
            offset: null,
          });
        },
      ),
    );
  });
});
