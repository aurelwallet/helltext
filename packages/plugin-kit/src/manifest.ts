import { z } from "zod";

import { ACCOUNT_TYPES, PAYMENT_TYPES } from "./lists/kinds";
import { PALETTE } from "./lists/palette";
import { currencyCode } from "./lists/validators";

// What a plugin is. A plugin's manifest lives in the
// repo as plugins/<id>/plugin.json and in the database with each published
// version; this schema checks it everywhere, so the publish script, the server
// and the phone agree on what a plugin can say.

// Local plugins run on the device and read its messages, Android only
// (iOS gives apps no SMS or notifications). `sms` reads the messages
// themselves, past ones too; `notifications` reads them as their
// notifications arrive, without the SMS permission. Server plugins run on
// Aurel's server, for every phone: `email` reads the emails a user forwards,
// with AI instead of recipes. Webhooks and APIs come later.
export const PLUGIN_CAPABILITIES = ["sms", "notifications", "email"] as const;
export type PluginCapability = (typeof PLUGIN_CAPABILITIES)[number];

// Where a plugin runs, said in its manifest. Each kind has its own
// capabilities. Left out, a plugin is local, as every plugin was before.
export const PLUGIN_KINDS = ["local", "server"] as const;
export type PluginKind = (typeof PLUGIN_KINDS)[number];
export const KIND_CAPABILITIES: Record<
  PluginKind,
  readonly PluginCapability[]
> = {
  local: ["sms", "notifications"],
  server: ["email"],
};

export function isServerPlugin(manifest: { kind: PluginKind }): boolean {
  return manifest.kind === "server";
}

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
// An SMS sender name (alphanumeric sender ID), like MPESA or Equity Bank.
const SENDER_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._&-]{0,19}$/u;
// A number in international form, like +254722000000.
const SENDER_NUMBER = /^\+[1-9]\d{6,14}$/;
// An Android app, for notifications, like com.safaricom.mpesa.
const APP = /^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)+$/;
// An email domain, like bank.example or alerts.bank.example.
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
// An email address, like alerts@bank.example.
const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(.+)$/;

export const versionSchema = z
  .string()
  .regex(VERSION, "must be a version like 1.0.0");

const slug = (what: string) =>
  z
    .string()
    .max(50)
    .regex(SLUG, `must be a ${what} like mpesa-sms: lowercase, with dashes`);

export const pluginIdSchema = slug("plugin id");

const text = (max: number) => z.string().trim().min(1, "is required").max(max);

// One kind of message a plugin reads, like M-Pesa's money sent to a person,
// and which of its accounts that money moves in. A plugin lists only what it
// reads today; its recipes for each are named `<ability>_v<N>`, with _ for -.
export const pluginAbilitySchema = z.strictObject({
  id: slug("ability id"),
  name: text(60),
  // Its badge in To review, like "PAID TO TILL".
  label: text(30),
  // Left out for a layer only: a bank confirming
  // a payment the user made to one of its customers, in no account of
  // theirs. Its recipes all stack on another plugin's message.
  account: slug("account id").optional(),
  // When its money moves between two of the provider's accounts (an agent
  // withdrawal: M-Pesa to cash), which way: it leaves `from` and arrives
  // in `to`, one of them `account`. With both ends mapped it's saved as a
  // transfer; otherwise as an ordinary transaction.
  transfer: z
    .strictObject({ from: slug("account id"), to: slug("account id") })
    .optional(),
  // Who charges its fees (M-Pesa's transaction cost), when it has any; the
  // fee is saved as an expense to them.
  fee: z.strictObject({ payee: text(100) }).optional(),
  // How its transactions were paid (a bank's card purchase: debit_card),
  // suggested when saving; left out, the account's usual one.
  paymentType: z
    .enum(PAYMENT_TYPES, "must be a supported payment type")
    .optional(),
  // Its messages are an extra fee on the transaction with the same source
  // id (Fuliza's access fee on the send it covered): added to that one's
  // fee, or on their own to `fee.payee` when it's gone.
  extraFee: z.literal(true).optional(),
  // Left out of what the plugin says it reads, for a message that's part
  // of another kind to the user (Fuliza's fee is part of a send's cost).
  hidden: z.literal(true).optional(),
});
export type PluginAbility = z.infer<typeof pluginAbilitySchema>;

// What a plugin says it reads: its abilities, less the `hidden` ones.
export function shownAbilities(manifest: {
  abilities: PluginAbility[];
}): PluginAbility[] {
  return manifest.abilities.filter((ability) => !ability.hidden);
}

// Whether the ability's money moves in this plugin account: its own, or
// either end of its transfer.
export function usesAccount(ability: PluginAbility, account: string): boolean {
  return (
    ability.account === account ||
    ability.transfer?.from === account ||
    ability.transfer?.to === account
  );
}

// A transfer ability's other end from its `account`; null for one that
// isn't a transfer.
export function transferEnd(ability: PluginAbility): string | null {
  const { transfer } = ability;
  if (!transfer) return null;
  return transfer.from === ability.account ? transfer.to : transfer.from;
}

// One of the provider's accounts its messages are about, like M-Pesa's
// wallet, M-Shwari or Pochi la Biashara. In setup each is mapped to one of
// the user's accounts or left untracked; at least one is mapped, and only
// mapped ones get transactions.
export const pluginAccountSchema = z.strictObject({
  id: slug("account id"),
  name: text(40),
  // For an account created in setup.
  type: z.enum(ACCOUNT_TYPES, "must be a supported account type"),
  // One line shown when picking the user's account for it, like what
  // leaving it out means.
  hint: text(160).optional(),
});

// Where a plugin's messages come from. A sender's name or number: the
// sender of an SMS, or the title of the notification an SMS app shows for
// it (the same message). An app: an app that posts its own notifications,
// like a bank's.
export const pluginSourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("name"),
    value: z.string().regex(SENDER_NAME, "must be a sender name like MPESA"),
  }),
  z.strictObject({
    kind: z.literal("number"),
    value: z
      .string()
      .regex(SENDER_NUMBER, "must be a number like +254722000000"),
  }),
  z.strictObject({
    kind: z.literal("app"),
    value: z
      .string()
      .max(150)
      .regex(APP, "must be an app like com.example.app"),
  }),
  // An email plugin's sender: one address, or every address at a domain
  // and its subdomains.
  z.strictObject({
    kind: z.literal("email"),
    value: z
      .string()
      .max(254)
      .refine(
        (value) => DOMAIN.test(ADDRESS.exec(value)?.[1] ?? ""),
        "must be an address like alerts@bank.example, in lowercase",
      ),
  }),
  z.strictObject({
    kind: z.literal("domain"),
    value: z
      .string()
      .max(253)
      .regex(DOMAIN, "must be a domain like bank.example, in lowercase"),
  }),
]);
export type PluginSource = z.infer<typeof pluginSourceSchema>;

function duplicates(values: string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) !== index);
}

export const manifestSchema = z
  .strictObject({
    id: pluginIdSchema,
    version: versionSchema,
    // Older apps don't get this version: builds before minAppVersion.
    minAppVersion: versionSchema,
    name: text(40),
    // One short line, shown under its name in Settings → Plugins and at
    // the start of its setup.
    description: text(120),
    // Its tile, near its brand's main color.
    color: z.enum(
      PALETTE,
      `must be one of the app's palette colors: ${PALETTE.join(", ")}`,
    ),
    kind: z.enum(PLUGIN_KINDS, "must be local or server").default("local"),
    capabilities: z.array(z.enum(PLUGIN_CAPABILITIES)).min(1),
    // The senders (SMS) or apps (notifications) it reads; the user can
    // add and remove some in setup.
    sources: z.array(pluginSourceSchema).default([]),
    // The currency its amounts are in, when the source always uses one.
    currency: currencyCode.optional(),
    // An email plugin's notes for the AI that reads its emails, like which
    // line holds the card's last digits.
    hints: text(2000).optional(),
    abilities: z.array(pluginAbilitySchema).min(1, "needs an ability"),
    // What it supports, in a few plain lines for the plugin page, apart
    // from the abilities that tie recipes to how money moves.
    supports: z
      .array(text(80))
      .min(1, "needs a line")
      .max(20, "can have at most 20 lines"),
    // Empty only when no ability has an account.
    accounts: z.array(pluginAccountSchema),
    // What's new in this version, in the plugin author's words, shown as
    // written on the plugin's page, like an app store's release notes.
    releaseNotes: z
      .array(text(200))
      .min(1, "needs release notes")
      .max(10, "can have at most 10 notes"),
  })
  .superRefine((manifest, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });

    for (const [field, values] of [
      ["capabilities", manifest.capabilities],
      ["sources", manifest.sources.map((s) => `${s.kind}:${s.value}`)],
      ["abilities", manifest.abilities.map((a) => a.id)],
      ["accounts", manifest.accounts.map((a) => a.id)],
    ] as const) {
      for (const value of duplicates([...values])) {
        issue([field], `has ${value} twice`);
      }
    }

    const known = (id: string) => manifest.accounts.some((a) => a.id === id);
    manifest.abilities.forEach((ability, index) => {
      if (ability.account === undefined) {
        if (ability.transfer || ability.extraFee) {
          issue(
            ["abilities", index, "account"],
            "is needed for a transfer or an extra fee",
          );
        }
        return;
      }
      if (!known(ability.account)) {
        issue(
          ["abilities", index, "account"],
          `${ability.account} isn't one of its accounts`,
        );
      }
      if (ability.extraFee && !ability.fee) {
        issue(
          ["abilities", index, "extraFee"],
          "needs a fee payee, for when it's on its own",
        );
      }
      if (ability.extraFee && ability.transfer) {
        issue(["abilities", index, "extraFee"], "can't be a transfer");
      }
      const { transfer } = ability;
      if (!transfer) return;
      for (const end of ["from", "to"] as const) {
        if (!known(transfer[end])) {
          issue(
            ["abilities", index, "transfer", end],
            `${transfer[end]} isn't one of its accounts`,
          );
        }
      }
      if (transfer.from === transfer.to) {
        issue(
          ["abilities", index, "transfer"],
          "must move money between two different accounts",
        );
      } else if (
        transfer.from !== ability.account &&
        transfer.to !== ability.account
      ) {
        issue(
          ["abilities", index, "transfer"],
          `must start or end in ${ability.account}, its account`,
        );
      }
    });
    if (
      manifest.accounts.length === 0 &&
      manifest.abilities.some((ability) => ability.account !== undefined)
    ) {
      issue(["accounts"], "needs an account");
    }
    if (manifest.abilities.every((ability) => ability.hidden)) {
      issue(["abilities"], "needs at least one ability that isn't hidden");
    }
    manifest.accounts.forEach((account, index) => {
      const used = manifest.abilities.some((a) => usesAccount(a, account.id));
      if (!used) {
        issue(["accounts", index], `${account.id} isn't used by an ability`);
      }
    });

    const server = isServerPlugin(manifest);
    manifest.capabilities.forEach((capability, index) => {
      if (!KIND_CAPABILITIES[manifest.kind].includes(capability)) {
        issue(
          ["capabilities", index],
          server
            ? `${capability} is for local plugins: a server plugin can read email`
            : `${capability} is for server plugins: set kind to server`,
        );
      }
    });
    if (!server && manifest.hints !== undefined) {
      issue(["hints"], "is only for email plugins");
    }

    manifest.sources.forEach((source, index) => {
      const email = source.kind === "email" || source.kind === "domain";
      if (email && !manifest.capabilities.includes("email")) {
        issue(
          ["sources", index],
          "is an email sender, but the plugin doesn't read email",
        );
      } else if (!email && server) {
        issue(
          ["sources", index],
          "must be an email or a domain: the plugin reads email",
        );
      } else if (
        source.kind === "app" &&
        !manifest.capabilities.includes("notifications")
      ) {
        issue(
          ["sources", index],
          "is an app, but the plugin doesn't read notifications",
        );
      }
    });
  });

export type PluginManifest = z.output<typeof manifestSchema>;

// --- Senders ---

const DIALABLE = /^[+\d][\d ()./-]*$/;

function digits(text: string): string {
  return text.replace(/\D/g, "");
}

// Whether a message's sender is one of these sources. Names compare
// case-insensitively. Numbers compare by their digits, so a source
// +254722000000 matches 254722000000, +254 722 000 000, and the national
// 0722000000 (a trunk 0 and the rest of the number, after a country code
// of one to three digits).
export function matchesSource(source: PluginSource, sender: string): boolean {
  const value = sender.trim();
  if (source.kind === "app") return value === source.value;
  if (source.kind === "email" || source.kind === "domain") {
    const address = emailAddress(value);
    if (!address) return false;
    if (source.kind === "email") return address === source.value;
    const domain = address.slice(address.lastIndexOf("@") + 1);
    return domain === source.value || domain.endsWith(`.${source.value}`);
  }
  if (source.kind === "name") {
    // toLowerCase is the same in every locale; toLocaleLowerCase is much
    // slower on phones (Hermes), and this runs for every message.
    return value.toLowerCase() === source.value.toLowerCase();
  }
  if (!DIALABLE.test(value)) return false;
  const wanted = digits(source.value);
  const got = digits(value);
  if (got === wanted) return true;
  if (!value.startsWith("+") && got.startsWith("0") && !got.startsWith("00")) {
    const national = got.slice(1);
    const country = wanted.length - national.length;
    return (
      national.length >= 6 &&
      country >= 1 &&
      country <= 3 &&
      wanted.endsWith(national)
    );
  }
  return value.startsWith("00") && got.slice(2) === wanted;
}

// The address in an email's From, like "PayPal <service@paypal.com>", in
// lowercase. Null when it has none.
export function emailAddress(from: string): string | null {
  const angled = /<([^<>\s]+)>\s*$/.exec(from)?.[1];
  const address = (angled ?? from).trim().toLowerCase();
  const match = ADDRESS.exec(address);
  return match && DOMAIN.test(match[1]!) ? address : null;
}

export function fromSources(sources: PluginSource[], sender: string): boolean {
  return sources.some((source) => matchesSource(source, sender));
}
