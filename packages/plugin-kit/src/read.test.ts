import { compile } from "@aurelwallet/helltext";
import { describe, expect, it } from "vitest";

import { readMessage } from "./read";

const compiled = compile(
  [
    "language 1",
    "defaults",
    '  currency "KES"',
    '  timezone "+03:00"',
    "recipe paid_v1",
    '  expect "Paid"',
    "  capture amount = money(mark required)",
    '  expect "on"',
    "  capture day = date",
    "  capture clock = time(24h)",
    "  output",
    '    type = "debit"',
    "    amount = amount",
    "    occurredAt = datetime(day, clock)",
  ].join("\n"),
);
if (!compiled.ok) throw new Error(JSON.stringify(compiled.errors));
const file = compiled.file;

const MESSAGE = "Paid KES 100.00 on 2026-11-01 13:00:00";
const at = (iso: string) => ({ now: new Date(iso) });

describe("reading a message's date", () => {
  it("takes one just before the message came", () => {
    const read = readMessage(file, MESSAGE, at("2026-11-01T10:01:00Z"));
    expect(read.result).toBe("transaction");
    if (read.result !== "transaction") return;
    expect(read.candidate.occurredAt).toBe("2026-11-01T13:00:00+03:00");
  });

  it("takes one up to a day after, for clocks and zones that differ", () => {
    expect(readMessage(file, MESSAGE, at("2026-10-31T11:00:00Z")).result).toBe(
      "transaction",
    );
  });

  it("refuses one more than a day after the message came", () => {
    const read = readMessage(file, MESSAGE, at("2026-10-31T09:00:00Z"));
    expect(read).toMatchObject({
      result: "unreadable",
      recipe: "paid_v1",
      reason: expect.stringContaining("too far from when the message came"),
    });
  });

  it("refuses one more than a year before it", () => {
    const old = "Paid KES 100.00 on 2024-11-01 13:00:00";
    expect(readMessage(file, old, at("2026-11-01T10:01:00Z")).result).toBe(
      "unreadable",
    );
    expect(
      readMessage(
        file,
        "Paid KES 100.00 on 3026-11-01 13:00:00",
        at("2026-11-01T10:01:00Z"),
      ).result,
    ).toBe("unreadable");
  });
});
