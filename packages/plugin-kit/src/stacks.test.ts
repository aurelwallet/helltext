import { compile, type Stack } from "@aurelwallet/helltext";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { Candidate } from "./candidate";
import { readMessage } from "./read";
import {
  checkStacks,
  stackedCandidate,
  stackReadings,
  stacksOnPlugins,
  type StackReading,
} from "./stacks";

// Ten minutes for every layer's plugin.
const stackAll = (readings: StackReading[]) =>
  stackReadings(readings, () => 600_000);

const candidate = (over: Partial<Candidate> = {}): Candidate => ({
  sourceId: "UK00000002",
  occurredAt: "2026-11-07T11:43:00+03:00",
  type: "debit",
  amount: 550_00,
  currency: "KES",
  payee: "KCB Paybill",
  note: null,
  fee: 13_00,
  balanceAfter: 1_000_00,
  account: "mpesa",
  ...over,
});

const relation = (over: Partial<Stack> = {}): Stack => ({
  plugin: "safaricom",
  ability: "send-to-paybill",
  match: [
    { field: "sourceId", op: "equals", value: "UK00000002" },
    {
      field: "amount",
      op: "equals",
      value: { amount: 550_00, currency: "KES" },
    },
    { field: "payee", op: "contains", value: "kcb" },
  ],
  ...over,
});

const base = (over: Partial<StackReading> = {}): StackReading => ({
  id: "base",
  plugin: "safaricom",
  ability: "send-to-paybill",
  candidate: candidate(),
  arrivedAt: "2026-11-07T08:43:30.000Z",
  accountId: "wallet",
  stacksOn: null,
  saved: false,
  standsAlone: false,
  ...over,
});

const layer = (over: Partial<StackReading> = {}): StackReading => ({
  id: "layer",
  plugin: "kcb",
  ability: "paybill-payment",
  candidate: candidate({
    sourceId: null,
    occurredAt: "2026-11-07T11:44:00+03:00",
    payee: "John Doe",
    note: "Via KCB Bank Paybill",
    fee: null,
    balanceAfter: null,
    account: null,
  }),
  arrivedAt: "2026-11-07T08:44:30.000Z",
  accountId: null,
  stacksOn: relation(),
  saved: false,
  standsAlone: false,
  ...over,
});

describe("stacking readings", () => {
  it("lays a layer on the base every line holds for", () => {
    expect(stackAll([base(), layer()])).toEqual(
      new Map([
        [
          "layer",
          { baseId: "base", apart: 60_000, late: false, transfer: false },
        ],
      ]),
    );
  });

  it("needs every line to hold", () => {
    for (const over of [
      { sourceId: "OTHER00000" },
      { amount: 551_00 },
      { currency: "UGX" as const },
      { payee: "Equity Paybill" },
      { payee: null },
    ]) {
      expect(
        stackAll([base({ candidate: candidate(over) }), layer()]).size,
      ).toBe(0);
    }
  });

  it("compares text exactly with =, and in any case with contains", () => {
    const lower = base({ candidate: candidate({ sourceId: "uk00000002" }) });
    expect(stackAll([lower, layer()]).size).toBe(0);
    const caps = base({ candidate: candidate({ payee: "KCB BANK" }) });
    expect(stackAll([caps, layer()]).size).toBe(1);
  });

  it("needs the plugin and ability the layer names", () => {
    expect(stackAll([base({ plugin: "airtel" }), layer()]).size).toBe(0);
    expect(stackAll([base({ ability: "send-to-till" }), layer()]).size).toBe(0);
  });

  it("needs the layer within its plugin's time of the base", () => {
    const at = (arrivedAt: string) => base({ arrivedAt });
    expect(stackAll([at("2026-11-07T08:34:30.000Z"), layer()]).size).toBe(1);
    expect(stackAll([at("2026-11-07T08:34:29.000Z"), layer()]).size).toBe(0);
    expect(
      stackReadings([at("2026-11-07T08:34:29.000Z"), layer()], (l) =>
        l.plugin === "kcb" ? 3_600_000 : 0,
      ).size,
    ).toBe(1);
  });

  it("takes a base stamped after it, within its time", () => {
    const at = (arrivedAt: string) => base({ arrivedAt });
    const same = at("2026-11-07T08:44:30.000Z");
    expect(stackAll([same, layer()]).size).toBe(1);
    const after = at("2026-11-07T08:45:00.000Z");
    expect(stackAll([after, layer()]).get("layer")?.baseId).toBe(after.id);
    expect(stackAll([at("2026-11-07T08:54:30.000Z"), layer()]).size).toBe(1);
    expect(stackAll([at("2026-11-07T08:54:31.000Z"), layer()]).size).toBe(0);
  });

  it("never lays a layer on a layer", () => {
    const other = layer({
      id: "other",
      plugin: "safaricom",
      ability: "send-to-paybill",
      candidate: candidate(),
    });
    expect(stackAll([other, layer()]).size).toBe(0);
  });

  it("leaves a layer taken off its base alone", () => {
    expect(stackAll([base(), layer({ standsAlone: true })]).size).toBe(0);
  });

  it("marks a layer on a saved base late", () => {
    expect(stackAll([base({ saved: true }), layer()]).get("layer")).toEqual({
      baseId: "base",
      apart: 60_000,
      late: true,
      transfer: false,
    });
  });

  it("takes the closest base, one for one", () => {
    const near = base({ id: "near", arrivedAt: "2026-11-07T08:44:00.000Z" });
    const second = layer({ id: "second" });
    const got = stackAll([base(), near, layer(), second]);
    expect(got.get("layer")?.baseId).toBe("near");
    expect(got.get("second")?.baseId).toBe("base");
  });

  it("is a transfer between two of the user's accounts, opposite ways", () => {
    const into = (over: Partial<StackReading>) =>
      layer({ candidate: candidate({ type: "credit" }), ...over });
    const transfer = (l: StackReading) =>
      stackAll([base(), l]).get("layer")?.transfer;
    expect(transfer(into({ accountId: "kcb" }))).toBe(true);
    expect(transfer(into({ accountId: null }))).toBe(false);
    expect(transfer(into({ accountId: "wallet" }))).toBe(false);
    expect(transfer(layer({ accountId: "kcb" }))).toBe(false);
  });

  it("is one for one and the same whatever order the messages come in", () => {
    const reading = fc.record({
      layer: fc.boolean(),
      minutes: fc.integer({ min: 0, max: 60 }),
      amount: fc.constantFrom(100_00, 200_00),
      ref: fc.constantFrom("AAAAAAAAAA", "BBBBBBBBBB"),
      saved: fc.boolean(),
      // Seconds after it happened that it came.
      late: fc.integer({ min: 0, max: 59 }),
    });
    fc.assert(
      fc.property(
        fc.array(reading, { maxLength: 14 }),
        fc.integer(),
        (list, seed) => {
          const readings = list.map((r, i) => {
            const occurredAt = new Date(
              Date.UTC(2026, 10, 7, 8, r.minutes),
            ).toISOString();
            const c = candidate({
              occurredAt,
              amount: r.amount,
              sourceId: r.ref,
            });
            const arrivedAt = new Date(
              Date.UTC(2026, 10, 7, 8, r.minutes, r.late),
            ).toISOString();
            return r.layer
              ? layer({
                  id: `r${i}`,
                  candidate: c,
                  arrivedAt,
                  stacksOn: relation({
                    match: [
                      { field: "sourceId", op: "equals", value: r.ref },
                      {
                        field: "amount",
                        op: "equals",
                        value: { amount: r.amount, currency: "KES" },
                      },
                    ],
                  }),
                })
              : base({ id: `r${i}`, candidate: c, arrivedAt, saved: r.saved });
          });
          const got = stackAll(readings);
          const byId = new Map(readings.map((r) => [r.id, r]));
          const bases = [...got.values()].map((m) => m.baseId);
          expect(new Set(bases).size).toBe(bases.length);
          for (const [layerId, match] of got) {
            const l = byId.get(layerId)!;
            const b = byId.get(match.baseId)!;
            expect(l.stacksOn).not.toBeNull();
            expect(b.stacksOn).toBeNull();
            expect(b.candidate.sourceId).toBe(l.candidate.sourceId);
            expect(b.candidate.amount).toBe(l.candidate.amount);
            expect(match.apart).toBeLessThanOrEqual(600_000);
            expect(match.late).toBe(b.saved);
            expect(
              Math.abs(Date.parse(b.arrivedAt) - Date.parse(l.arrivedAt)),
            ).toBe(match.apart);
          }
          const shuffled = [...readings]
            .map((r, i) => ({ r, k: Math.imul(i + 1, seed | 1) % 1009 }))
            .sort((a, b) => a.k - b.k)
            .map(({ r }) => r);
          expect(stackAll(shuffled)).toEqual(got);
        },
      ),
    );
  });
});

describe("a base with its layer laid on", () => {
  it("takes every field the layer set, keeping its own source and account", () => {
    const got = stackedCandidate(candidate(), layer().candidate);
    expect(got).toEqual({
      ...candidate(),
      occurredAt: "2026-11-07T11:44:00+03:00",
      payee: "John Doe",
      note: "Via KCB Bank Paybill",
    });
  });

  it("drops the base's fee and balance when the layer's currency differs", () => {
    const got = stackedCandidate(
      candidate(),
      candidate({ currency: "USD", amount: 4_25, fee: null }),
    );
    expect(got).toMatchObject({
      currency: "USD",
      fee: null,
      balanceAfter: null,
    });
  });
});

const LAYER_SOURCE = [
  "language 2",
  "defaults",
  '  currency "KES"',
  '  timezone "+03:00"',
  "recipe paybill_payment_v1",
  "  capture amount = money(mark required)",
  '  expect "sent to"',
  '  capture person = text until "on"',
  '  expect "on"',
  "  capture day = date",
  "  capture clock = time(24h)",
  '  expect "Ref"',
  "  capture ref = code(length 10, caps, ascii)",
  "  output",
  '    type = "debit"',
  "    amount = amount",
  "    occurredAt = datetime(day, clock)",
  "    payee = person",
  "  stacks on safaricom send-to-paybill",
  "    base.sourceId = ref",
  "    base.amount = amount",
].join("\n");

function compiled(source: string) {
  const result = compile(source);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.file;
}

describe("reading a layer", () => {
  it("carries what it stacks on", () => {
    const read = readMessage(
      compiled(LAYER_SOURCE),
      "KES 550.00 sent to John Doe on 2026-11-07 11:43:00 Ref UK00000002",
      { now: new Date("2026-11-07T08:44:00Z") },
    );
    expect(read.result === "transaction" && read.stacksOn).toEqual({
      plugin: "safaricom",
      ability: "send-to-paybill",
      match: [
        { field: "sourceId", op: "equals", value: "UK00000002" },
        {
          field: "amount",
          op: "equals",
          value: { amount: 550_00, currency: "KES" },
        },
      ],
    });
  });
});

describe("checking a plugin's stacks", () => {
  const file = compiled(LAYER_SOURCE);
  const abilities = new Map([["safaricom", ["send-to-paybill"]]]);

  it("passes a stack on a known plugin's ability", () => {
    expect(checkStacks(file, abilities)).toEqual([]);
    expect(stacksOnPlugins(file)).toEqual(["safaricom"]);
  });

  it("needs the plugin and the ability to exist", () => {
    expect(checkStacks(file, new Map())).toEqual([
      "recipe paybill_payment_v1 stacks on safaricom, which isn't a plugin",
    ]);
    expect(
      checkStacks(file, new Map([["safaricom", ["send-to-till"]]])),
    ).toEqual([
      "recipe paybill_payment_v1 stacks on safaricom send-to-paybill, which isn't one of its abilities",
    ]);
  });
});
