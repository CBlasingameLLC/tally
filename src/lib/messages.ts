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
import { MAX_ANNUAL_RATE } from "./format";
import { normalizeContact, normalizeHandle } from "./payLinks";
import { readRoster, type RosterEntry } from "./room";
import {
  fail,
  optional,
  pack,
  readAmount,
  readArray,
  readCurrency,
  readDate,
  readDescription,
  readExtra,
  readICloudLink,
  readInt,
  readNote,
  readObject,
  readOneOf,
  readText,
  readUid,
  unpack,
} from "./wire";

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

/** "You're in": the key to a shared trip, from the friend who started it. */
export interface TripMessage {
  kind: "trip";
  from: Sender;
  tripUid: string;
  name: string;
  currency: string;
  /** Which of `members` the reader is. */
  mid: string;
  members: RosterEntry[];
  /** An iCloud link that lets the reader in. */
  room: string;
}

/** What can go in a Messages bubble. */
export type BubbleMessage =
  | DealMessage
  | PaymentMessage
  | CloseMessage
  | SplitMessage
  | PicksMessage;

export type ShareMessage = BubbleMessage | FriendMessage | NudgeMessage | TripMessage;

/** Connecting and sharing a trip take the app itself, and a nudge has its own
 *  way of being a text. */
export const fitsBubble = (message: ShareMessage): message is BubbleMessage =>
  message.kind !== "friend" && message.kind !== "nudge" && message.kind !== "trip";

const MAX_ITEMS = 100;
export const MAX_NUDGE = 400;

export const encodeMessage = (message: ShareMessage): string => pack(message);

/** Find an encoded message in whatever was pasted: a bare code, a link, or a
 *  whole text message with a link in it. */
export function findEncoded(text: string): string | undefined {
  return text.match(/tab[12]-[A-Za-z0-9_-]{16,}/)?.[0];
}

export function decodeMessage(encoded: string): ShareMessage | null {
  try {
    return readMessage(unpack(encoded));
  } catch {
    return null;
  }
}

// ---------- Validation ----------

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
        inbox: readICloudLink(raw.inbox),
      };
    case "nudge":
      return {
        kind: "nudge",
        from,
        text: readText(raw.text, MAX_NUDGE),
        debtUid: optional(raw.debtUid, readUid),
        pay: optional(raw.pay, readPay),
      };
    case "trip": {
      const members = readRoster(raw.members);
      const mid = readUid(raw.mid);
      if (!members.some((m) => m.mid === mid)) fail();
      return {
        kind: "trip",
        from,
        tripUid: readUid(raw.tripUid),
        name: readDescription(raw.name),
        currency: readCurrency(raw.currency),
        mid,
        members,
        room: readICloudLink(raw.room),
      };
    }
    default:
      return fail();
  }
}
