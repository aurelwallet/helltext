import type { Defaults, Matcher } from "../compiled";
import { compile, formatError } from "../compiler/compile";
import { prepareHost, type Host } from "../host";
import { matchAtCursor, type Match, type MatchContext } from "../matchers";
import { normalise } from "../message";
import type { CalendarDate } from "../value";

// The host the spec's examples run with (section 20), plus currencies that
// share "$", and one without a minor unit.
export const TEST_HOST: Host = {
  currencies: [
    { code: "USD", decimals: 2, marks: ["$", "US$"] },
    { code: "CAD", decimals: 2, marks: ["$", "C$"] },
    { code: "AUD", decimals: 2, marks: ["$", "A$"] },
    { code: "EUR", decimals: 2, marks: ["€"] },
    { code: "GBP", decimals: 2, marks: ["£"] },
    { code: "INR", decimals: 2, marks: ["₹", "Rs"] },
    { code: "KES", decimals: 2, marks: ["Ksh"] },
    { code: "JPY", decimals: 0, marks: ["¥"] },
  ],
};

const prepared = prepareHost(TEST_HOST);

// Compiles `expect <matcher>` with these default lines.
export function matcherOf(
  source: string,
  defaults: string[] = [],
): { matcher: Matcher; defaults: Defaults } {
  const file = [
    "language 1",
    ...(defaults.length > 0
      ? ["defaults", ...defaults.map((line) => `  ${line}`)]
      : []),
    "recipe r",
    `  expect ${source}`,
  ].join("\n");
  const result = compile(file);
  if (!result.ok) throw new Error(result.errors.map(formatError).join("\n"));
  const [step] = result.file.recipes[0].steps;
  if (step.op !== "expect") throw new Error("not an expect step");
  return { matcher: step.match[0], defaults: result.file.defaults };
}

export function contextOf(
  message: string,
  defaults: Defaults = {},
  today: CalendarDate | null = null,
): MatchContext {
  return {
    text: normalise(message),
    defaults,
    host: prepared,
    today,
    received: null,
  };
}

export type Read = { match: Match; rest: string } | null;

// Reads `matcher` at the start of `message`, with what's left after it.
export function read(
  source: string,
  message: string,
  options: { defaults?: string[]; today?: CalendarDate; at?: number } = {},
): Read {
  const { matcher, defaults } = matcherOf(source, options.defaults);
  const ctx = contextOf(message, defaults, options.today ?? null);
  const match = matchAtCursor(matcher, ctx, options.at ?? 0);
  return match ? { match, rest: ctx.text.slice(match.end) } : null;
}

export function valueOf(
  source: string,
  message: string,
  options?: Parameters<typeof read>[2],
): Match["value"] | undefined {
  return read(source, message, options)?.match.value;
}
