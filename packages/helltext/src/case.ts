// SPEC.md section 4.4: simple case folding, the same as a `/…/iu` pattern
// compares, so words and patterns agree on case.

function single(text: string): boolean {
  return (
    text.length === 1 || (text.length === 2 && text.codePointAt(0)! > 0xffff)
  );
}

// Dotless ı has no simple folding, but its uppercase is a plain I.
const DOTLESS_I = "\u0131";

function foldUncached(char: string): string {
  if (char === DOTLESS_I) return char;
  const lower = char.toLowerCase();
  const base = single(lower) ? lower : char;
  const upper = base.toUpperCase();
  if (!single(upper)) return base;
  const back = upper.toLowerCase();
  return single(back) ? back : base;
}

// Matching folds the same characters again and again, and the case
// functions are slow on phones (Hermes), so each one is worked out once.
const folded = new Map<string, string>();

function foldChar(char: string): string {
  const code = char.charCodeAt(0);
  if (char.length === 1 && code < 128) {
    return code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : char;
  }
  let result = folded.get(char);
  if (result === undefined) {
    result = foldUncached(char);
    folded.set(char, result);
  }
  return result;
}

function isAscii(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 127) return false;
  }
  return true;
}

export function fold(text: string): string {
  // ASCII folds to its lowercase: only A–Z change.
  if (isAscii(text)) return text.toLowerCase();
  let out = "";
  for (const char of text) out += foldChar(char);
  return out;
}

export function sameText(a: string, b: string): boolean {
  return fold(a) === fold(b);
}
