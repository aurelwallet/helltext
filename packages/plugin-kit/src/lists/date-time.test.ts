import { describe, expect, it } from "vitest";

import { dateTime } from "./date-time";

describe("dateTime", () => {
  const schema = dateTime("must be a date and time with an offset");

  it("takes a moment with an offset or Z", () => {
    expect(schema.safeParse("2026-11-02T08:00:00+03:00").success).toBe(true);
    expect(schema.safeParse("0001-01-01T00:00:00Z").success).toBe(true);
    expect(schema.safeParse("9999-12-31T23:59:59Z").success).toBe(true);
  });

  it("refuses a moment Postgres or an ISO string can't hold", () => {
    expect(schema.safeParse("0000-01-01T00:00:00Z").success).toBe(false);
    expect(schema.safeParse("0001-01-01T00:00:00+03:00").success).toBe(false);
    expect(schema.safeParse("9999-12-31T23:00:00-03:00").success).toBe(false);
  });
});
