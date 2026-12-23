import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { compile } from "./compiler/compile";
import { scan } from "./compiler/lexer";
import { example } from "./conformance/spec";
import { format } from "./format";

const examples = ["20.1", "20.2", "20.3", "20.4", "20.6"].map(
  (section) => example(section).source!,
);

// What a file means: compiled, without the lines things are on. A plugin's
// ability file has no language line of its own.
function meaning(source: string): unknown {
  const whole = /^\s*(#.*\s*)*language/.test(source)
    ? source
    : `language 2\n${source}`;
  const result = compile(whole);
  return JSON.parse(
    JSON.stringify(result, (key, value) =>
      key === "line" || key === "column" ? undefined : (value as unknown),
    ),
  );
}

describe("format", () => {
  it("lays a file out", () => {
    expect(
      format(
        [
          "",
          "language   2",
          "defaults",
          '\tcurrency "KES"',
          "# Paid at a till",
          "recipe till_v1",
          "",
          '    when contains "paid to"and not starts with "Failed"   ',
          "    #the reference",
          "    capture code=code( length 10 ,caps )",
          "    optional",
          '        expect ~ "Confirmed"|"Sent"',
          "    either",
          "        skip 2 words",
          "",
          "    or",
          "        skip end#nothing left",
          "    check words(code) 1 .. 6 and not(cost-1 > - 2)",
          "",
          "",
          "    output",
          '        type="debit"',
          "    stacks on bank-2 send-to-till",
          "        base.amount=amount*2",
        ].join("\r\n"),
      ),
    ).toBe(`language 2

defaults
  currency "KES"

# Paid at a till
recipe till_v1
  when contains "paid to" and not starts with "Failed"
  # the reference
  capture code = code(length 10, caps)
  optional
    expect ~"Confirmed" | "Sent"
  either
    skip 2 words
  or
    skip end  # nothing left
  check words(code) 1..6 and not (cost - 1 > -2)

  output
    type = "debit"
  stacks on bank-2 send-to-till
    base.amount = amount * 2
`);
  });

  it("keeps a comment in the block it's lined up with", () => {
    const source = `recipe a
  optional
    skip word
    # the end of optional
  # before output
  output
    # the first field
    amount = amount
  # the end of a

# About b, not above it

# b
recipe b
  skip word
# the last line
`;
    expect(format(source)).toBe(source);
  });

  it("leaves strings and patterns alone", () => {
    const source = `recipe a
  expect "a  #b \\"c\\""
  capture /x  ( \\/ [/#] )  y/is
`;
    expect(format(source)).toBe(source);
  });

  it("says where a line can't be read", () => {
    expect(() => format('recipe a\n  expect "open')).toThrow(
      "unterminated string (2:10)",
    );
    expect(format("")).toBe("");
  });

  it("finds the spec's examples laid out already", () => {
    for (const source of examples) expect(format(source)).toBe(source);
  });

  it("puts any of them back after its spacing is changed, meaning the same", async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...examples),
        fc.constantFrom("\t", " ", "    "),
        fc.constantFrom("\n", "\r\n"),
        fc.array(fc.nat(3), { minLength: 1 }),
        (source, indent, end, sizes) => {
          let used = 0;
          const extra = () => sizes[used++ % sizes.length];
          const messy = source
            .split("\n")
            .map((line) => {
              if (line === "") return "\n".repeat(extra());
              const [, spaces, said] = /^( *)(.*)$/.exec(line)!;
              return (
                indent.repeat(spaces.length / 2) + said + " ".repeat(extra())
              );
            })
            .join("\n")
            .replaceAll("\n", end);
          const tidy = format(messy);
          expect(tidy).toBe(format(source));
          expect(meaning(tidy)).toEqual(meaning(source));
        },
      ),
    );
  });

  // Any spacing between tokens, and none where the source has some.
  it("means the same however it was spaced, and formats once for all", async () => {
    const word = fc.constantFrom(
      ..."and or not if in contains check until amount cost-1 day-first 12h 3 0.5 .. . != <= = < + - * ( ) [ ] , | ~".split(
        " ",
      ),
      '"a b"',
      "/a b/i",
      "stacks on",
      "# said",
    );
    await fc.assert(
      fc.property(
        fc.array(fc.tuple(word, fc.constantFrom(" ", "  ")), { minLength: 1 }),
        (parts) => {
          const once = format(parts.flat().join(""));
          expect(format(once)).toBe(once);
          const said = (text: string) =>
            scan(text.trim()).tokens.map((token) => ({ ...token, col: 0 }));
          expect(said(once)).toEqual(said(parts.flat().join("")));
        },
      ),
    );
  });
});
