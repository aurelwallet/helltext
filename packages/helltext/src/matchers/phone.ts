import type { PhoneOptions } from "../compiled";
import { boundaryAt, isDigit, type Match, type MatchContext } from "./context";

// SPEC.md section 12.7.

const INTERNATIONAL: [number, number] = [8, 15];
const NATIONAL: [number, number] = [7, 12];
const MIN_SHOWN = 4;
const UNMASKED = 3;

// Separators between groups of digits: one space, dash or dot, with a
// bracket before or after it: " ", "-", " (", ") ", ")-".
const SEPARATOR = /^(\)?)([ .-]?)(\(?)/;

function isMask(char: string, previous: string): boolean {
  if (char === "*" || char === "•") return true;
  // x stands for a digit only inside a group: 0700xxx002.
  return (char === "x" || char === "X") && /^[\dxX*•]$/.test(previous);
}

export function matchPhone(
  ctx: MatchContext,
  pos: number,
  options: PhoneOptions,
): Match | null {
  const text = ctx.text;
  const national = options.national ?? ctx.defaults.phones;
  let prefix = "";
  let at = pos;
  if (text[at] === "+") prefix = "+";
  else if (text.startsWith("00", at)) prefix = "00";
  else if (!national || !text.startsWith(national.trunk, at)) return null;
  at += prefix.length;
  if (!isDigit(text[at] ?? "")) return null;

  let body = "";
  let open = false;
  for (;;) {
    const char = text[at] ?? "";
    if (isDigit(char) || (body !== "" && isMask(char, text[at - 1]))) {
      body += char;
      at++;
      continue;
    }
    const sep = SEPARATOR.exec(text.slice(at))!;
    const [all, close, , opening] = sep;
    if (all === "") break;
    if ((close && !open) || (opening && open && !close)) break;
    const next = text[at + all.length] ?? "";
    if (!isDigit(next) && next !== "*" && next !== "•") break;
    if (close) open = false;
    if (opening) open = true;
    at += all.length;
  }
  if (open || !boundaryAt(text, at)) return null;

  const masks = [...body].filter((c) => !isDigit(c)).length;
  if (/\D/.test(body.slice(0, UNMASKED))) return null;
  if (body.length - masks < MIN_SHOWN) return null;
  const counted = prefix ? body.length : body.length - national!.trunk.length;
  const [min, max] = prefix ? INTERNATIONAL : NATIONAL;
  if (counted < min || counted > max) return null;
  if (options.digits) {
    const [low, high] = options.digits;
    if (body.length < low || body.length > high) return null;
  }
  return {
    start: pos,
    end: at,
    value: { type: "phone", phone: prefix + body },
  };
}
