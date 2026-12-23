import { describe, expect, it } from "vitest";

import { normalise } from "../message";
import { compiled } from "../testing/run";
import { after, moneyIn, readExample } from "./aurel";
import { code, codes, example } from "./spec";

// SPEC.md 20.1: a mobile money confirmation.
const { source, rows } = example("20.1");
const file = compiled(source!);
const [full, variants, paybill, wrongClock, anyClock, otp] = rows;

describe("20.1 A mobile money confirmation", () => {
  it("has the rows these tests cover", () => {
    expect(rows).toHaveLength(6);
  });

  const message = code(full[0]);
  const result = full[1];
  const expected = {
    sourceId: after(result, "sourceId"),
    type: after(result, "type"),
    amount: moneyIn(result, "amount"),
    occurredAt: after(result, "occurredAt"),
    payee: after(result, "payee"),
    balanceAfter: moneyIn(result, "balanceAfter"),
    phone: after(result, "phone"),
  };
  // "excerpt up to `Ksh0.00.`": the normalised message, to there.
  const upTo = after(result, "excerpt up to");
  const excerptOf = (text: string) => {
    const normalised = normalise(text);
    return normalised.slice(0, normalised.indexOf(upTo) + upTo.length);
  };

  it("reads the full message", () => {
    expect(result).toMatch(/^`match`:/);
    expect(result).toContain("fee empty");
    expect(readExample(file, message)).toEqual({
      result: "match",
      recipe: "sent",
      output: { ...expected, excerpt: excerptOf(message) },
    });
  });

  // Each variant in the row, as a change to the full message, and the phone
  // it gives ("as written, or left out").
  const changes: Record<
    string,
    { change: (m: string) => string; phone?: string | null }
  > = {
    "Ksh 70.00": { change: (m) => m.replace("Ksh70.00", "Ksh 70.00") },
    "KES70.00": { change: (m) => m.replace("Ksh70.00", "KES70.00") },
    "02/10/2026": { change: (m) => m.replace("2/10/26", "02/10/2026") },
    "8:14PM": { change: (m) => m.replace("8:14 PM", "8:14PM") },
    "8:14 p.m.": { change: (m) => m.replace("8:14 PM.", "8:14 p.m.") },
    "0700 000 002": { change: (m) => m.replace("0700000002", "0700 000 002") },
    "+254700000002": {
      change: (m) => m.replace("0700000002", "+254700000002"),
      phone: "+254700000002",
    },
    "0700***002": {
      change: (m) => m.replace("0700000002", "0700***002"),
      phone: "0700***002",
    },
    "no phone": { change: (m) => m.replace(" 0700000002", ""), phone: null },
    confirmed: { change: (m) => m.replace("Confirmed", "confirmed") },
    Confimred: { change: (m) => m.replace("Confirmed", "Confimred") },
    "line breaks": {
      change: (m) => m.replaceAll(". ", ".\n").replace("sent to", "sent\r\nto"),
    },
  };

  it("lists the variants these tests cover", () => {
    const named = [...codes(variants[0]), "no phone", "line breaks"];
    expect(named.sort()).toEqual(Object.keys(changes).sort());
    expect(variants[0]).toMatch(/\bno phone\b/);
    expect(variants[0]).toMatch(/\bline breaks\b/);
    expect(variants[1]).toBe(
      "The same match (`phone` as written, or left out)",
    );
  });

  it.each(Object.entries(changes))(
    "reads it with %s",
    (_, { change, phone }) => {
      const changed = change(message);
      expect(changed).not.toBe(message);
      const { phone: _phone, ...rest } = expected;
      const output = {
        ...rest,
        excerpt: excerptOf(changed),
        ...(phone === null ? {} : { phone: phone ?? expected.phone }),
      };
      expect(readExample(file, changed)).toEqual({
        result: "match",
        recipe: "sent",
        output,
      });
    },
  );

  it("finds a paybill message unsupported", () => {
    expect(paybill[1]).toBe("`unsupported`");
    expect(readExample(file, code(paybill[0]))).toEqual({
      result: "unsupported",
      recipe: "paybill",
    });
  });

  it("can't read a 24-hour time with time(12h)", () => {
    const [kind, failure] = codes(wrongClock[1]);
    expect(kind).toBe("unreadable");
    expect(readExample(file, code(wrongClock[0]))).toMatchObject({
      result: "unreadable",
      failure: { message: failure },
    });
  });

  it("reads it with time instead of time(12h)", () => {
    expect(anyClock[0]).toContain("with `clock = time` instead of `time(12h)`");
    const changed = compiled(
      source!.replace("clock = time(12h)", "clock = time"),
    );
    expect(readExample(changed, code(anyClock[0]))).toMatchObject({
      result: "match",
      output: { occurredAt: after(anyClock[1], "occurredAt") },
    });
  });

  it("ignores messages no recipe applies to", () => {
    expect(otp[1]).toBe("`none`");
    expect(readExample(file, code(otp[0]))).toEqual({ result: "none" });
  });
});
