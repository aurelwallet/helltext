import { describe, expect, it } from "vitest";

import {
  emailAddress,
  isServerPlugin,
  manifestSchema,
  matchesSource,
} from "./manifest";
import { checkRecipes } from "./publishing";

const base = {
  id: "northbridge-email",
  version: "1.0.0",
  minAppVersion: "1.9.0",
  name: "Northbridge Bank",
  description: "Reads Northbridge Bank's card and account alerts.",
  color: "#3b82f6",
  abilities: [
    {
      id: "card-purchase",
      name: "Card purchases",
      label: "CARD",
      account: "card",
    },
  ],
  supports: ["Card purchases"],
  accounts: [{ id: "card", name: "Debit card", type: "bank" }],
  releaseNotes: ["First version"],
};

const email = {
  ...base,
  kind: "server",
  capabilities: ["email"],
  sources: [
    { kind: "email", value: "alerts@northbridge.example" },
    { kind: "domain", value: "northbridge.example" },
  ],
  hints: "The card's last four digits follow 'ending'.",
};

const issues = (manifest: unknown) => {
  const parsed = manifestSchema.safeParse(manifest);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message);
};

describe("email plugins", () => {
  it("are server plugins, with email senders and hints", () => {
    const parsed = manifestSchema.parse(email);
    expect(isServerPlugin(parsed)).toBe(true);
    expect(parsed.hints).toBe(email.hints);
  });

  it("say so with kind, and a plugin without one is local", () => {
    const local = manifestSchema.parse({ ...base, capabilities: ["sms"] });
    expect(local.kind).toBe("local");
    expect(isServerPlugin(local)).toBe(false);
    expect(issues({ ...email, kind: undefined })).toContain(
      "email is for server plugins: set kind to server",
    );
    expect(issues({ ...email, kind: "cloud" })).toEqual([
      "must be local or server",
    ]);
  });

  it("can't mix with local capabilities or senders", () => {
    expect(issues({ ...email, capabilities: ["email", "sms"] })).toEqual([
      "sms is for local plugins: a server plugin can read email",
    ]);
    expect(
      issues({ ...email, sources: [{ kind: "name", value: "MPESA" }] }),
    ).toEqual(["must be an email or a domain: the plugin reads email"]);
    expect(
      issues({
        ...base,
        capabilities: ["sms"],
        sources: [{ kind: "domain", value: "bank.example" }],
      }),
    ).toEqual(["is an email sender, but the plugin doesn't read email"]);
    expect(
      issues({ ...base, capabilities: ["sms"], hints: "Some notes" }),
    ).toEqual(["is only for email plugins"]);
  });

  it("refuses senders that aren't lowercase addresses or domains", () => {
    for (const source of [
      { kind: "email", value: "Alerts@Bank.example" },
      { kind: "email", value: "alerts@bank" },
      { kind: "email", value: "bank.example" },
      { kind: "domain", value: "@bank.example" },
      { kind: "domain", value: "localhost" },
    ]) {
      expect(issues({ ...email, sources: [source] })).toHaveLength(1);
    }
  });

  it("have no recipes", () => {
    const parsed = manifestSchema.parse(email);
    expect(checkRecipes(parsed, { recipes: [] } as never)).toEqual([]);
    expect(
      checkRecipes(parsed, {
        recipes: [{ name: "card_purchase_v1" }],
      } as never),
    ).toEqual(["an email plugin has no recipes: AI reads its emails"]);
  });
});

describe("matching an email's sender", () => {
  it("finds the address in a From line", () => {
    expect(emailAddress("PayPal <Service@Intl.PayPal.com>")).toBe(
      "service@intl.paypal.com",
    );
    expect(emailAddress(" alerts@bank.example ")).toBe("alerts@bank.example");
    expect(emailAddress("Bank Alerts")).toBeNull();
    expect(emailAddress("MPESA")).toBeNull();
  });

  it("matches an address, or a domain and its subdomains", () => {
    const address = { kind: "email", value: "alerts@bank.example" } as const;
    const domain = { kind: "domain", value: "bank.example" } as const;
    expect(matchesSource(address, "Bank <ALERTS@bank.example>")).toBe(true);
    expect(matchesSource(address, "news@bank.example")).toBe(false);
    expect(matchesSource(domain, "news@bank.example")).toBe(true);
    expect(matchesSource(domain, "x@cards.bank.example")).toBe(true);
    expect(matchesSource(domain, "x@notbank.example")).toBe(false);
    expect(matchesSource(domain, "x@bank.example.evil.example")).toBe(false);
    expect(matchesSource(domain, "bank.example")).toBe(false);
  });
});
