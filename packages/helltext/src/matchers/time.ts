import { fold } from "../case";
import type { TimeOptions } from "../compiled";
import {
  boundaryAt,
  digitsAt,
  foldedAt,
  type Match,
  type MatchContext,
} from "./context";

// SPEC.md section 12.6.

const MERIDIEM: [string[], string[]] = [
  ["am", "a.m."],
  ["pm", "p.m."],
];

function meridiemAt(
  ctx: MatchContext,
  pos: number,
): { pm: boolean; end: number } | null {
  const [am, pm] = ctx.defaults.meridiem ?? MERIDIEM;
  const words = [
    ...am.map((word) => ({ word: fold(word), pm: false })),
    ...pm.map((word) => ({ word: fold(word), pm: true })),
  ].sort((a, b) => b.word.length - a.word.length);
  for (const { word, pm: isPm } of words) {
    const end = foldedAt(ctx.text, pos, word);
    if (end !== null && boundaryAt(ctx.text, end)) return { pm: isPm, end };
  }
  return null;
}

const OFFSET = /^([+-])(\d{1,2})(?::?(\d{2}))?/;
const NAMED_ZONE = /^(?:UTC|GMT)/i;

// A zone at `pos`: Z, UTC, GMT, GMT+3, +03:00, +0300. Minutes east of UTC.
export function zoneAt(
  text: string,
  pos: number,
): { offset: number; end: number } | null {
  const rest = text.slice(pos);
  if (rest[0] === "Z" && boundaryAt(text, pos + 1))
    return { offset: 0, end: pos + 1 };
  const named = NAMED_ZONE.exec(rest);
  const at = named ? named[0].length : 0;
  const offset = OFFSET.exec(rest.slice(at));
  // A bare offset needs its minutes: "+03:00" or "+0300", not "+3".
  if (offset && (named || offset[3] !== undefined)) {
    const hours = Number(offset[2]);
    const minutes = Number(offset[3] ?? "0");
    if (hours > 23 || minutes > 59) return null;
    const end = pos + at + offset[0].length;
    if (!boundaryAt(text, end)) return null;
    const sign = offset[1] === "-" ? -1 : 1;
    return { offset: sign * (hours * 60 + minutes), end };
  }
  if (named && boundaryAt(text, pos + at)) return { offset: 0, end: pos + at };
  return null;
}

function twoDigits(text: string, pos: number): number | null {
  const digits = digitsAt(text, pos);
  return digits.length === 2 ? Number(digits) : null;
}

export function matchTime(
  ctx: MatchContext,
  pos: number,
  options: TimeOptions,
): Match | null {
  const text = ctx.text;
  const clock = options.clock ?? "either";
  const hours = digitsAt(text, pos);
  let hour: number;
  let minute: number;
  let second = 0;
  let end: number;

  if (options.compact && hours.length === 4) {
    hour = Number(hours.slice(0, 2));
    minute = Number(hours.slice(2));
    end = pos + 4;
  } else {
    if (
      hours.length < 1 ||
      hours.length > 2 ||
      text[pos + hours.length] !== ":"
    ) {
      return null;
    }
    hour = Number(hours);
    end = pos + hours.length + 1;
    const minutes = twoDigits(text, end);
    if (minutes === null) return null;
    minute = minutes;
    end += 2;
    if (text[end] === ":") {
      const seconds = twoDigits(text, end + 1);
      if (seconds === null) return null;
      second = seconds;
      end += 3;
    }
  }
  if (minute > 59 || second > 59) return null;

  const meridiem =
    clock === "24h" ? null : meridiemAt(ctx, text[end] === " " ? end + 1 : end);
  if (clock === "12h" && !meridiem) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem.pm ? 12 : 0);
    end = meridiem.end;
  } else if (hour > 23) {
    return null;
  }

  let offset: number | null = null;
  if (options.zone) {
    const zone = zoneAt(text, text[end] === " " ? end + 1 : end);
    if (zone) {
      offset = zone.offset;
      end = zone.end;
    }
  }
  return {
    start: pos,
    end,
    value: { type: "time", hour, minute, second, offset },
  };
}
