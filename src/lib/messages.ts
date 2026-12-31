// What two phones say to each other.
//
// There is no server of ours. Anything shared with a friend — an offer, a
// payment to confirm, a receipt to pick from — is packed whole into a link that
// the user sends themselves, or into an iCloud inbox only that friend can open
// (features/mail.ts). A link's data sits after the "#", which browsers never
// transmit to the website hosting the page. Anyone holding the link can read it,
// so a message only ever carries what the recipient needs.
//
// Everything decoded here came from outside the app, so decoding validates
// every field and returns null for anything off.

import type { DealTerms, PayHandles } from "../db/models";
import { CURRENCIES } from "./currency";
import { MAX_ANNUAL_RATE } from "./format";
import { normalizeContact, normalizeHandle } from "./payLinks";

export interface Sender {
  uid: string;
  name: string;
  /** Sent from the iPhone app, where bubbles open. */
  app?: true;
}

export interface DealMessage {
  kind: "deal";
  dealUid: string;
  from: Sender;
  /** First name of who it's meant for, since anyone can open a link. */
  to?: string;
  action: "offer" | "accept" | "decline";
  /** How many offers have been made, counting this one. */
  round: number;
  /** True when the sender is the one lending. */
  senderLends: boolean;
  terms: DealTerms;
  note?: string;
  at: number;
}

/** "sent": the sender says they paid. "received": the sender confirms having
 *  been paid. "unseen": the sender looked and it hasn't arrived. */
export interface PaymentMessage {
  kind: "payment";
  action: "sent" | "received" | "unseen";
  paymentUid: string;
  debtUid: string;
  from: Sender;
  amountCents: number;
  currency: string;
  date: number;
  note?: string;
  description?: string;
}

/** The person owed has closed the debt. */
export interface CloseMessage {
  kind: "close";
  debtUid: string;
  from: Sender;
  status: "forgiven" | "settled";
  description?: string;
  at: number;
}

export interface SplitMessage {
  kind: "split";
  splitUid: string;
  from: Sender;
  title: string;
  currency: string;
  date: number;
  items: { id: string; description: string; amountCents: number }[];
  taxCents: number;
  tipCents: number;
  discountCents: number;
  /** Who's at the table; ids only mean something to the sender's phone. */
  people: { id: number; name: string }[];
}

export interface PicksMessage {
  kind: "picks";
  splitUid: string;
  from: Sender;
  participantId: number;
  itemIds: string[];
}

/** Connecting with a friend. An invite goes out as a link; saying yes to it
 *  goes back through the inbox the invite opened. */
export interface FriendMessage {
  kind: "friend";
  action: "invite" | "accept";
  from: Sender;
  to?: string;
  /** An iCloud link that lets the reader write to the sender. */
  inbox: string;
}

/** "Hey, you owe me", to a friend I'm connected with. */
export interface NudgeMessage {
  kind: "nudge";
  from: Sender;
  text: string;
  /** The debt it's about, when it's one we've both agreed to. */
  debtUid?: string;
  /** Where to pay me. */
  pay?: PayHandles;
}

/** What can go in a Messages bubble. */
export type BubbleMessage =
  | DealMessage
  | PaymentMessage
  | CloseMessage
  | SplitMessage
  | PicksMessage;

export type ShareMessage = BubbleMessage | FriendMessage | NudgeMessage;

/** Connecting takes the app itself, and a nudge has its own way of being a text. */
export const fitsBubble = (message: ShareMessage): message is BubbleMessage =>
  message.kind !== "friend" && message.kind !== "nudge";

const PREFIX = "tab2-";
/** Before SHORTHAND. Links like this are still out there. */
const FIRST_PREFIX = "tab1-";
const MAX_CENTS = 100_000_000; // $1M — far beyond friends, short of overflow
const MAX_ITEMS = 100;
export const MAX_NUDGE = 400;

// ---------- Encoding ----------

function toBase64Url(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(binary, (c) => c.charCodeAt(0)),
  );
}

// The stretches of JSON every message repeats, each swapped for one control
// character, which makes links less than half as long. JSON never contains a
// raw control character, so nothing a person types can be mistaken for one.
//
// This is part of the format: both phones need the same list in the same order.
// Add to the end, never edit.
const SHORTHAND = [
  '{"kind":"deal","dealUid":"',
  '{"kind":"payment",',
  '{"kind":"close",',
  '{"kind":"split","splitUid":"',
  '{"kind":"picks","splitUid":"',
  '"from":{"uid":"',
  '","name":"',
  '","app":true},',
  '"to":"',
  '"action":"offer",',
  '"action":"accept",',
  '"action":"decline",',
  '"round":',
  '"senderLends":true,',
  '"senderLends":false,',
  '"terms":{"amountCents":',
  ',"currency":"USD",',
  '"description":"',
  '"interestType":"none"',
  '"interestType":"simple","interestRate":',
  '"dueDate":',
  '"perk":"',
  '"startDate":',
  '"note":"',
  '"at":',
  '"debtUid":"',
  '"paymentUid":"',
  '"date":',
  '","amountCents":',
  '},{"id":"',
  '"taxCents":0,"tipCents":0,"discountCents":0,',
];

const shorten = (json: string) =>
  SHORTHAND.reduce((s, long, i) => s.replaceAll(long, String.fromCharCode(i + 1)), json);

const expand = (short: string) =>
  short.replace(/[\x01-\x1f]/g, (c) => SHORTHAND[c.charCodeAt(0) - 1]);

export function encodeMessage(message: ShareMessage): string {
  return PREFIX + toBase64Url(shorten(JSON.stringify(message)));
}

/** Find an encoded message in whatever was pasted: a bare code, a link, or a
 *  whole text message with a link in it. */
export function findEncoded(text: string): string | undefined {
  return text.match(/tab[12]-[A-Za-z0-9_-]{16,}/)?.[0];
}

export function decodeMessage(encoded: string): ShareMessage | null {
  const short = encoded.startsWith(PREFIX);
  if (!short && !encoded.startsWith(FIRST_PREFIX)) return null;
  try {
    const text = fromBase64Url(encoded.slice(PREFIX.length));
    return readMessage(JSON.parse(short ? expand(text) : text));
  } catch {
    return null;
  }
}

// ---------- Validation ----------
//
// Each reader returns a clean value or throws; decodeMessage turns any throw
// into null. Objects are rebuilt field by field so nothing unexpected rides in.

type Raw = Record<string, unknown>;

function fail(): never {
  throw new Error("Unreadable message");
}

function readObject(value: unknown): Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : fail();
}

function readArray<T>(value: unknown, max: number, read: (item: unknown) => T): T[] {
  return Array.isArray(value) && value.length <= max ? value.map(read) : fail();
}

function readInt(value: unknown, min: number, max: number): number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max
    ? (value as number)
    : fail();
}

function readText(value: unknown, max: number): string {
  if (typeof value !== "string") return fail();
  const text = value.trim();
  return text.length > 0 && text.length <= max ? text : fail();
}

function optional<T>(value: unknown, read: (value: unknown) => T): T | undefined {
  return value === undefined || value === null ? undefined : read(value);
}

function readOneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  return allowed.includes(value as T) ? (value as T) : fail();
}

const readUid = (v: unknown) =>
  typeof v === "string" && /^[A-Za-z0-9]{4,32}$/.test(v) ? v : fail();
const readAmount = (v: unknown) => readInt(v, 1, MAX_CENTS);
const readExtra = (v: unknown) => readInt(v, 0, MAX_CENTS);
const readCurrency = (v: unknown) => readOneOf(v, CURRENCIES);
// 2000 through 2100.
const readDate = (v: unknown) => readInt(v, 946_684_800_000, 4_102_444_800_000);
const readDescription = (v: unknown) => readText(v, 120);
const readNote = (v: unknown) => readText(v, 280);

/** Only ever iCloud's own links: this one gets opened by the phone. */
function readInbox(value: unknown): string {
  const url = new URL(readText(value, 600));
  return url.protocol === "https:" && /^(www\.)?icloud\.com(\.cn)?$/.test(url.hostname) && !url.port
    ? url.href
    : fail();
}

function readPay(value: unknown): PayHandles {
  const raw = readObject(value);
  const handle = (v: unknown) => normalizeHandle(readText(v, 60)) ?? fail();
  const contact = (v: unknown) => normalizeContact(readText(v, 120)) ?? fail();
  return {
    venmo: optional(raw.venmo, handle),
    cashtag: optional(raw.cashtag, handle),
    zelle: optional(raw.zelle, contact),
    phone: optional(raw.phone, contact),
  };
}

function readSender(value: unknown): Sender {
  const raw = readObject(value);
  return {
    uid: readUid(raw.uid),
    name: readText(raw.name, 60),
    ...(raw.app === true && { app: true }),
  };
}

function readTerms(value: unknown): DealTerms {
  const raw = readObject(value);
  const interestType = readOneOf(raw.interestType, ["none", "simple", "compound"] as const);
  const rate = raw.interestRate;
  if (
    interestType !== "none" &&
    !(typeof rate === "number" && rate > 0 && rate <= MAX_ANNUAL_RATE)
  ) {
    fail();
  }
  return {
    amountCents: readAmount(raw.amountCents),
    currency: readCurrency(raw.currency),
    description: optional(raw.description, readDescription),
    interestType,
    interestRate: interestType === "none" ? undefined : (rate as number),
    compoundPeriodsPerYear:
      interestType === "compound" ? readInt(raw.compoundPeriodsPerYear, 1, 365) : undefined,
    dueDate: optional(raw.dueDate, readDate),
    perk: optional(raw.perk, readDescription),
    startDate: optional(raw.startDate, readDate),
  };
}

function readMessage(value: unknown): ShareMessage {
  const raw = readObject(value);
  const from = readSender(raw.from);
  switch (raw.kind) {
    case "deal":
      return {
        kind: "deal",
        dealUid: readUid(raw.dealUid),
        from,
        to: optional(raw.to, (v) => readText(v, 60)),
        action: readOneOf(raw.action, ["offer", "accept", "decline"] as const),
        round: readInt(raw.round, 1, 1000),
        senderLends: typeof raw.senderLends === "boolean" ? raw.senderLends : fail(),
        terms: readTerms(raw.terms),
        note: optional(raw.note, readNote),
        at: readDate(raw.at),
      };
    case "payment":
      return {
        kind: "payment",
        action: readOneOf(raw.action, ["sent", "received", "unseen"] as const),
        paymentUid: readUid(raw.paymentUid),
        debtUid: readUid(raw.debtUid),
        from,
        amountCents: readAmount(raw.amountCents),
        currency: readCurrency(raw.currency),
        date: readDate(raw.date),
        note: optional(raw.note, readNote),
        description: optional(raw.description, readDescription),
      };
    case "close":
      return {
        kind: "close",
        debtUid: readUid(raw.debtUid),
        from,
        status: readOneOf(raw.status, ["forgiven", "settled"] as const),
        description: optional(raw.description, readDescription),
        at: readDate(raw.at),
      };
    case "split":
      return {
        kind: "split",
        splitUid: readUid(raw.splitUid),
        from,
        title: readDescription(raw.title),
        currency: readCurrency(raw.currency),
        date: readDate(raw.date),
        items: readArray(raw.items, MAX_ITEMS, (v) => {
          const item = readObject(v);
          return {
            id: readUid(item.id),
            description: readDescription(item.description),
            amountCents: readAmount(item.amountCents),
          };
        }),
        taxCents: readExtra(raw.taxCents),
        tipCents: readExtra(raw.tipCents),
        discountCents: readExtra(raw.discountCents),
        people: readArray(raw.people, MAX_ITEMS, (v) => {
          const person = readObject(v);
          return {
            id: readInt(person.id, 0, Number.MAX_SAFE_INTEGER),
            name: readText(person.name, 60),
          };
        }),
      };
    case "picks":
      return {
        kind: "picks",
        splitUid: readUid(raw.splitUid),
        from,
        participantId: readInt(raw.participantId, 0, Number.MAX_SAFE_INTEGER),
        itemIds: readArray(raw.itemIds, MAX_ITEMS, readUid),
      };
    case "friend":
      return {
        kind: "friend",
        action: readOneOf(raw.action, ["invite", "accept"] as const),
        from,
        to: optional(raw.to, (v) => readText(v, 60)),
        inbox: readInbox(raw.inbox),
      };
    case "nudge":
      return {
        kind: "nudge",
        from,
        text: readText(raw.text, MAX_NUDGE),
        debtUid: optional(raw.debtUid, readUid),
        pay: optional(raw.pay, readPay),
      };
    default:
      return fail();
  }
}
