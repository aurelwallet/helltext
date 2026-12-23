import type { Pattern } from "../compiled";
import { text } from "../value";
import type { Match, MatchContext } from "./context";

// SPEC.md section 12.9. A pattern sees the message from the cursor on, so
// `^` is the cursor and `$` the end of the message.

const compiled = new WeakMap<Pattern, { sticky: RegExp; search: RegExp }>();

function regexps(pattern: Pattern): { sticky: RegExp; search: RegExp } {
  let found = compiled.get(pattern);
  if (!found) {
    found = {
      sticky: new RegExp(pattern.source, `${pattern.flags}y`),
      search: new RegExp(pattern.source, `${pattern.flags}g`),
    };
    compiled.set(pattern, found);
  }
  return found;
}

function toMatch(result: RegExpExecArray, offset: number): Match {
  const start = offset + result.index;
  const groups: Record<string, string | null> = {};
  for (const [name, value] of Object.entries(result.groups ?? {})) {
    groups[name] = value ?? null;
  }
  // Group 1 if there is one, else the whole match.
  const captured = result.length > 1 ? result[1] : result[0];
  return {
    start,
    end: start + result[0].length,
    value: captured === undefined ? null : text(captured),
    groups,
  };
}

export function matchPattern(
  ctx: MatchContext,
  pos: number,
  pattern: Pattern,
): Match | null {
  const re = regexps(pattern).sticky;
  re.lastIndex = 0;
  const result = re.exec(ctx.text.slice(pos));
  return result ? toMatch(result, pos) : null;
}

// The earliest match at or after `from`, at any position.
export function searchPattern(
  ctx: MatchContext,
  from: number,
  pattern: Pattern,
): Match | null {
  const re = regexps(pattern).search;
  re.lastIndex = 0;
  const result = re.exec(ctx.text.slice(from));
  return result ? toMatch(result, from) : null;
}
