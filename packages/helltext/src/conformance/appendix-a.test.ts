import { describe, expect, it } from "vitest";

import { aurelContract } from "./aurel";

// SPEC.md Appendix A, read as a contract.
describe("Appendix A: Aurel's contract", () => {
  it("reads as the contract Aurel passes", () => {
    expect(aurelContract()).toEqual([
      { name: "sourceId", type: "text", required: false, maxLength: 100 },
      {
        name: "type",
        type: "text",
        required: true,
        values: ["debit", "credit"],
      },
      { name: "amount", type: "money", required: true, positive: true },
      { name: "occurredAt", type: "datetime", required: true },
      { name: "payee", type: "text", required: false, maxLength: 100 },
      { name: "note", type: "text", required: false, maxLength: 500 },
      {
        name: "fee",
        type: "money",
        required: false,
        positive: true,
        currency: { sameAs: "amount" },
      },
      {
        name: "balanceAfter",
        type: "money",
        required: false,
        currency: { sameAs: "amount" },
      },
    ]);
  });
});
