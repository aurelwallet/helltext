import { z } from "zod";

// ISO 8601 with an offset or Z. The moment must fall in years 1 to 9999
// UTC: Postgres refuses year 0, and a later year has no ISO string.
export function dateTime(error: string) {
  return z.iso.datetime({ offset: true, error }).refine((value) => {
    const year = new Date(value).getUTCFullYear();
    return year >= 1 && year <= 9999;
  }, "is out of range");
}
