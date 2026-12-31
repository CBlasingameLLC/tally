// The app's half of iMessage: what it tells the extension, and playing back
// what happened in Messages while it was closed. See lib/chat.ts.

import { db, getSettings, peekSettings, updateSettings } from "../db/db";
import type { Debt, Person } from "../db/models";
import { samePerson, type ChatEvent, type ChatPerson, type Snapshot } from "../lib/chat";
import { moveKey } from "../lib/deal";
import { debtOutstandingCents } from "../lib/debtMath";
import {
  decodeMessage,
  encodeMessage,
  type PaymentMessage,
  type Sender,
  type ShareMessage,
} from "../lib/messages";
import { splitTotalCents } from "../lib/split";
import { personNets } from "./balances";
import { dealTold, receiveDeal, recordSentDeal } from "./deals/api";
import { comesFrom, findSender, linkSender, mySender } from "./identity";
import {
  acceptPayment,
  findSharedDebt,
  receiveClose,
  receivePaymentReply,
  recordSentPayment,
} from "./payments/shared";
import { addPerson } from "./people/api";
import { receivePicks, splitMessage } from "./splits/api";

/** Safe inside a live query: reads only. */
export async function buildSnapshot(): Promise<Snapshot> {
  const settings = await peekSettings();
  const me = mySender(settings);
  const people = await db.people.orderBy("name").toArray();
  const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? "Someone";

  const debts: Snapshot["debts"] = [];
  for (const debt of await db.debts.where("status").equals("open").toArray()) {
    if (!debt.uid) continue;
    const payments = await db.payments.where("debtId").equals(debt.id!).toArray();
    debts.push({
      uid: debt.uid,
      person: { id: debt.personId, name: nameOf(debt.personId) },
      owedToMe: debt.direction === "owedToMe",
      outstandingCents: debtOutstandingCents(debt, payments),
      currency: debt.currency,
      description: debt.description,
    });
  }

  const deals = await db.deals.where("status").anyOf("myMove", "theirMove").toArray();

  const receipts: Snapshot["receipts"] = [];
  if (me) {
    for (const split of await db.splits.where("status").equals("draft").toArray()) {
      if (split.participantIds.length < 2 || !split.items.some((i) => i.amountCents > 0)) continue;
      const message = splitMessage(split, me, nameOf);
      const code = encodeMessage({
        ...message,
        items: message.items.filter((i) => i.amountCents > 0),
      });
      receipts.push({
        code,
        title: message.title,
        totalCents: splitTotalCents(split),
        currency: split.currency,
      });
    }
  }

  return {
    currency: settings.defaultCurrency,
    me,
    handles: settings.myHandles,
    people: await Promise.all(
      people.map(async (p) => ({
        id: p.id!,
        name: p.name,
        remoteUid: p.remoteUid,
        nets: await personNets(p.id!),
      })),
    ),
    debts,
    deals: deals.map((d) => ({ uid: d.uid, person: { id: d.personId, name: nameOf(d.personId) } })),
    receipts,
  };
}

async function resolvePerson(person: ChatPerson, from?: Sender): Promise<number> {
  const known = from && (await findSender(from));
  if (known) return known.id!;
  if (person.id !== undefined && (await db.people.get(person.id))) return person.id;
  const name = person.name.trim().toLowerCase();
  const sameName = await db.people.filter((p) => p.name.toLowerCase() === name).first();
  return sameName?.id ?? (await addPerson(person.name));
}

/**
 * Whether something they sent, about a deal or debt I have with one friend, is
 * from that friend. The extension has asked already when it couldn't tell, so
 * who it says the message is from counts for as much as the phone's own uid.
 */
async function isFromFriend(message: ShareMessage, who: ChatPerson): Promise<boolean> {
  let personId: number | undefined;
  if (message.kind === "deal") {
    personId = (await db.deals.where("uid").equals(message.dealUid).first())?.personId;
  } else if (message.kind === "payment" || message.kind === "close") {
    personId = (await findSharedDebt(message.debtUid))?.personId;
  }
  const friend: Person | undefined = personId === undefined ? undefined : await db.people.get(personId);
  if (!friend || (await comesFrom(friend, message.from))) return true;
  const { id, name } = friend;
  if (!samePerson(who, who.id === undefined ? { name } : { id, name })) return false;
  await linkSender(id!, message.from);
  return true;
}

/** Only the person who's owed can say a payment arrived; only the one who owes
 *  can say they sent it. */
function mayPlay(debt: Debt, message: PaymentMessage, dir: ChatEvent["dir"]): boolean {
  const senderIsOwed = message.action !== "sent";
  const iAmOwed = debt.direction === "owedToMe";
  return debt.currency === message.currency && senderIsOwed === (iAmOwed === (dir === "out"));
}

/** Returns false when it doesn't fit what's on this phone. */
async function play(event: ChatEvent): Promise<boolean> {
  const message = decodeMessage(event.code);
  if (!message) return false;
  const mine = event.dir === "out";

  if (mine) {
    // Something was sent before the app knew who I am: that's who I am now.
    const settings = await getSettings();
    if (!settings.myUid) {
      await updateSettings({ myUid: message.from.uid, myName: message.from.name });
    }
  } else if (!(await isFromFriend(message, event.person))) {
    return false;
  }

  switch (message.kind) {
    case "deal": {
      const personId = await resolvePerson(event.person, mine ? undefined : message.from);
      const received = await (mine ? recordSentDeal : receiveDeal)(message, personId);
      if (mine && received.ok) {
        await dealTold(received.dealId, moveKey(message));
      }
      return received.ok;
    }
    case "payment": {
      const debt = await findSharedDebt(message.debtUid);
      if (!debt || !mayPlay(debt, message, event.dir)) return false;
      if (mine) {
        if (message.action === "sent") await recordSentPayment(debt, message);
        else if (message.action === "received") {
          const { id } = await acceptPayment(debt, message);
          await db.payments.update(id!, { untold: undefined });
        }
      } else if (message.action !== "sent") {
        await receivePaymentReply(debt, message);
      }
      return true;
    }
    case "close": {
      const debt = await findSharedDebt(message.debtUid);
      if (mine || !debt || debt.direction !== "iOwe") return false;
      await receiveClose(debt, message);
      return true;
    }
    case "picks":
      try {
        return mine || (await receivePicks(message)) !== undefined;
      } catch {
        return false;
      }
    case "split":
      return true;
    default:
      // These don't travel by bubble.
      return false;
  }
}

/**
 * Bring the ledger up to date with what happened in Messages, oldest first.
 * Every step is safe to repeat, so being closed halfway and starting over is
 * fine. Returns how many didn't fit what's on this phone.
 */
export async function playChatEvents(events: ChatEvent[]): Promise<number> {
  let skipped = 0;
  for (const event of events) {
    if (!(await play(event))) skipped += 1;
  }
  return skipped;
}
