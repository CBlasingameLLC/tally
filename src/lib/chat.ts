// What the app and its iMessage extension tell each other.
//
// On iPhone they're two programs that can't see each other's data, sharing one
// folder. The app leaves a Snapshot there: just enough to know who's who and
// what's owed. The extension leaves ChatEvents: every message the person sent
// or acted on inside Messages, which the app plays back into the real ledger
// the next time it opens (features/chat.ts). The extension never works out a
// balance and never writes the ledger itself.

import type { PayHandles } from "../db/models";
import { decodeMessage, type Sender, type ShareMessage } from "./messages";
import { isFrom } from "./who";

export interface Snapshot {
  currency: string;
  me?: Sender;
  /** Where I can be paid, for nudges. */
  handles?: PayHandles;
  people: {
    id: number;
    name: string;
    remoteUid?: string;
    nets: { currency: string; netCents: number }[];
  }[];
  /** Open debts both sides agreed to. */
  debts: ChatDebt[];
  /** Offers still open, and who each one is with. */
  deals: { uid: string; person: ChatPerson }[];
  /** Unfinished receipts friends could pick from, as encoded split messages. */
  receipts: { code: string; title: string; totalCents: number; currency: string }[];
}

export interface ChatDebt {
  uid: string;
  person: ChatPerson;
  /** True when they owe me. */
  owedToMe: boolean;
  outstandingCents: number;
  currency: string;
  description?: string;
}

/** Who a chat is with. Messages only gives an anonymous id, so I say who it is
 *  once. No `id` means someone the app hasn't met yet. */
export interface ChatPerson {
  id?: number;
  name: string;
}

export interface ChatEvent {
  id: string;
  /** "in": they sent it and I acted on it. "out": I sent it. */
  dir: "in" | "out";
  /** The encoded message. */
  code: string;
  person: ChatPerson;
}

/** Whether two mentions are the same friend. Ids settle it when there are any. */
export function samePerson(a: ChatPerson, b: ChatPerson): boolean {
  return a.id !== undefined || b.id !== undefined
    ? a.id === b.id
    : a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
}

/** What the extension remembers between openings. */
export interface ChatMemory {
  /** My identity, if I sent something before the app had one. */
  me?: Sender;
  /** Conversation → who it's with. */
  people: Record<string, ChatPerson>;
}

export const EMPTY_SNAPSHOT: Snapshot = {
  currency: "USD",
  people: [],
  debts: [],
  deals: [],
  receipts: [],
};

/** iMessage refuses a link longer than this. */
export const MAX_CHAT_URL = 5000;

/** Which of my people sent this, if I can tell without asking. */
export function knownPerson(from: Sender, snapshot: Snapshot): ChatPerson | undefined {
  const person = snapshot.people.find((p) => p.remoteUid === from.uid);
  return person && { id: person.id, name: person.name };
}

/**
 * When a message is about something I have going with one friend but seems to
 * come from somebody else, that friend. In a group chat anyone can tap a bubble.
 * `sender` is who we'd otherwise take it to be from.
 */
export function mixedUpWith(
  message: ShareMessage,
  sender: ChatPerson,
  snapshot: Snapshot,
  waiting: ChatEvent[],
): ChatPerson | undefined {
  let friend: ChatPerson | undefined;
  if (message.kind === "deal") {
    friend =
      snapshot.deals.find((d) => d.uid === message.dealUid)?.person ??
      waiting.find((e) => {
        const earlier = decodeMessage(e.code);
        return earlier?.kind === "deal" && earlier.dealUid === message.dealUid;
      })?.person;
  } else if (message.kind === "payment" || message.kind === "close") {
    friend = knownDebts(snapshot, waiting).find((d) => d.uid === message.debtUid)?.person;
  }
  if (!friend || samePerson(friend, sender)) return undefined;
  const { id, name } = friend;
  const remoteUid = snapshot.people.find((p) => p.id === id)?.remoteUid;
  return isFrom({ name, remoteUid }, message.from) ? undefined : friend;
}

/**
 * Agreed debts this phone knows about: the app's, plus any deal shaken on in
 * Messages since the app was last opened.
 */
export function knownDebts(snapshot: Snapshot, waiting: ChatEvent[]): ChatDebt[] {
  const debts = new Map(snapshot.debts.map((d) => [d.uid, d]));
  for (const event of waiting) {
    const message = decodeMessage(event.code);
    if (message?.kind !== "deal" || message.action !== "accept" || debts.has(message.dealUid)) {
      continue;
    }
    debts.set(message.dealUid, {
      uid: message.dealUid,
      person: event.person,
      // `senderLends` is about whoever sent it: me on the way out, them on the way in.
      owedToMe: message.senderLends === (event.dir === "out"),
      outstandingCents: message.terms.amountCents,
      currency: message.terms.currency,
      description: message.terms.description,
    });
  }
  return [...debts.values()];
}
