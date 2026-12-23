// UTC offsets for zones (SPEC.md section 13.3): an offset like "+03:00", or
// an IANA name, from the host's time zone database.

export type LocalTime = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const OFFSET = /^([+-])(\d{2}):(\d{2})$/;
const HOURS_12 = 12 * 60 * 60 * 1000;
const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatter(zone: string): Intl.DateTimeFormat | null {
  if (!formatters.has(zone)) {
    try {
      formatters.set(
        zone,
        new Intl.DateTimeFormat("en-US", {
          timeZone: zone,
          hourCycle: "h23",
          year: "numeric",
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "numeric",
          second: "numeric",
        }),
      );
    } catch {
      formatters.set(zone, null);
    }
  }
  return formatters.get(zone)!;
}

function utc(local: LocalTime): number {
  const date = new Date(0);
  date.setUTCFullYear(local.year, local.month - 1, local.day);
  date.setUTCHours(local.hour, local.minute, local.second, 0);
  return date.getTime();
}

// The zone's offset, in minutes, at an instant.
function offsetAt(format: Intl.DateTimeFormat, ms: number): number {
  const parts: Record<string, number> = {};
  for (const part of format.formatToParts(ms)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  const local = utc({
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  });
  return Math.round((local - Math.floor(ms / 1000) * 1000) / 60_000);
}

export function parseOffset(zone: string): number | null {
  const match = OFFSET.exec(zone);
  if (!match) return null;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === "-" ? -minutes : minutes;
}

// The offset of a local time in a zone. A time that happens twice, when
// clocks go back, takes its first offset; one that's skipped, when they go
// forward, takes the offset from before the change.
export function zoneOffset(zone: string, local: LocalTime): number | null {
  const fixed = parseOffset(zone);
  if (fixed !== null) return fixed;
  const format = formatter(zone);
  if (!format) return null;
  const asUtc = utc(local);
  const before = offsetAt(format, asUtc - HOURS_12);
  const after = offsetAt(format, asUtc + HOURS_12);
  for (const offset of [before, after]) {
    if (offsetAt(format, asUtc - offset * 60_000) === offset) return offset;
  }
  return before;
}

// The local time at an instant in a zone, or in UTC without one, with the
// zone's offset then, in minutes.
export function localTime(
  zone: string | undefined,
  now: Date,
): LocalTime & { offset: number } {
  const ms = now.getTime();
  let offset = 0;
  if (zone !== undefined) {
    const fixed = parseOffset(zone);
    const format = fixed === null ? formatter(zone) : null;
    offset = fixed ?? (format ? offsetAt(format, ms) : 0);
  }
  const local = new Date(ms + offset * 60_000);
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    second: local.getUTCSeconds(),
    offset,
  };
}
