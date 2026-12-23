import type { Matcher } from "../compiled";
import { skipGap } from "../message";
import { matchCode } from "./code";
import type { Match, MatchContext } from "./context";
import { matchDate } from "./date";
import { matchMoney, matchNumber } from "./number";
import { matchPattern } from "./pattern";
import { matchPhone } from "./phone";
import { matchTime } from "./time";
import { matchWordCount, matchWords } from "./words";

export type { Match, MatchContext } from "./context";
export { searchPattern } from "./pattern";

// SPEC.md section 12: whether `matcher` matches exactly at `pos`.
export function matchAt(
  matcher: Matcher,
  ctx: MatchContext,
  pos: number,
): Match | null {
  if ("words" in matcher) {
    return matchWords(ctx, pos, matcher.words, matcher.fuzzy === true);
  }
  if ("code" in matcher) return matchCode(ctx, pos, matcher.code);
  if ("number" in matcher) return matchNumber(ctx, pos, matcher.number);
  if ("money" in matcher) return matchMoney(ctx, pos, matcher.money);
  if ("date" in matcher) return matchDate(ctx, pos, matcher.date);
  if ("time" in matcher) return matchTime(ctx, pos, matcher.time);
  if ("phone" in matcher) return matchPhone(ctx, pos, matcher.phone);
  if ("word" in matcher) {
    return matchWordCount(ctx, pos, matcher.word.min, matcher.word.max);
  }
  if ("pattern" in matcher) return matchPattern(ctx, pos, matcher.pattern);
  // end: nothing but gap characters remain.
  const end = ctx.text.length;
  return skipGap(ctx.text, pos) === end
    ? { start: pos, end, value: null }
    : null;
}

// At the cursor: after a gap, except for `end`.
export function matchAtCursor(
  matcher: Matcher,
  ctx: MatchContext,
  cursor: number,
): Match | null {
  const pos = "end" in matcher ? cursor : skipGap(ctx.text, cursor);
  return matchAt(matcher, ctx, pos);
}
