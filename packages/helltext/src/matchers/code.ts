import type { CodeOptions } from "../compiled";
import { charAt, isWordStart } from "../message";
import { text } from "../value";
import { isAlphanumeric, type Match, type MatchContext } from "./context";

// SPEC.md section 12.2.

const DEFAULT_LENGTH: [number, number] = [1, 40];
const LOWERCASE = /[\p{Ll}\p{Lt}]/u;
const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
const ASCII = /^[A-Za-z0-9]+$/;

export function matchCode(
  ctx: MatchContext,
  pos: number,
  options: CodeOptions,
): Match | null {
  if (!isWordStart(ctx.text, pos)) return null;
  let end = pos;
  let length = 0;
  for (let char = charAt(ctx.text, end); char && isAlphanumeric(char);) {
    end += char.length;
    length++;
    char = charAt(ctx.text, end);
  }
  const code = ctx.text.slice(pos, end);
  const [min, max] = options.length ?? DEFAULT_LENGTH;
  if (length < min || length > max) return null;
  if (options.caps && LOWERCASE.test(code)) return null;
  if (options.letters && DIGIT.test(code)) return null;
  if (options.digits && LETTER.test(code)) return null;
  if (options.mixed && !(LETTER.test(code) && DIGIT.test(code))) return null;
  if (options.ascii && !ASCII.test(code)) return null;
  return { start: pos, end, value: text(code) };
}
