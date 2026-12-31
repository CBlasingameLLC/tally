// Connected friends. An invite, once taken, gives each of us an inbox the other
// can write to, and from then on what we send each other skips the link. The
// messages are the same ones links carry (lib/messages.ts) and go through the
// same `receive*` functions, so everything true of a link is true here: safe to
// take in twice, and nobody gets to say what isn't theirs to say.
//
// What's different is knowing who it's from. Only one iCloud account can write
// to an inbox, so mail in Gabe's is from whoever I gave Gabe's invite to. That's
// why an answer to an invite is checked with `comesFrom` before it counts.

import { useLiveQuery } from "dexie-react-hooks";
import { db, getSettings } from "../db/db";
import type { Mail, Person } from "../db/models";
import { mailLine } from "../lib/mailLine";
import {
  decodeMessage,
  encodeMessage,
  type FriendMessage,
  type NudgeMessage,
  type Sender,
  type ShareMessage,
} from "../lib/messages";
import { nativeExtras, type Mailbox } from "../lib/platform";
import { newUid } from "../lib/uid";
import { firstName } from "../lib/who";
import { receiveDeal } from "./deals/api";
import { comesFrom, linkSender, mySender } from "./identity";
import { findSharedDebt, receiveClose, receivePaymentReply } from "./payments/shared";
import { receivePicks } from "./splits/api";

/** Only the iPhone app has one. */
export const canConnect = (): boolean => nativeExtras() !== null;

function mailbox(): Mailbox {
  const extras = nativeExtras();
  if (!extras) throw new Error("Connecting works in the iPhone app.");
  return extras.mail;
}

/** Whether what I send this person can go straight to them. */
export const isConnected = (person: Person | undefined): boolean =>
  canConnect() && person?.outbox !== undefined;

async function me(): Promise<Sender> {
  const sender = mySender(await getSettings());
  if (!sender) throw new Error("Say what friends should call you first.");
  return sender;
}

// ---------- Connecting ----------

/** Set up an invite for one friend, unless one's already out. */
export async function makeInvite(person: Person): Promise<void> {
  if (person.invite) return;
  const inbox = `friend-${newUid()}`;
  const invite = await mailbox().open({ inbox, name: firstName(person.name), invite: true });
  await db.people.update(person.id!, { inbox, invite });
  await closeInboxes({ inbox: person.inbox });
}

export const inviteMessage = (person: Person, from: Sender): FriendMessage => ({
  kind: "friend",
  action: "invite",
  from,
  to: firstName(person.name).slice(0, 60),
  inbox: person.invite!,
});

/** Say yes to a friend's invite: take the inbox they made for me, and send one
 *  back for them. `name` is what I call them. `who` finds or adds them, and is
 *  only asked once it's worked. */
export async function acceptInvite(
  message: FriendMessage,
  name: string,
  who: () => Promise<number>,
): Promise<number> {
  const box = mailbox();
  const from = await me();
  // Mine first: it's what's likely to go wrong, and theirs can only be taken once.
  const inbox = `friend-${newUid()}`;
  const link = await box.open({ inbox, name: firstName(name), invite: false });
  let outbox: string;
  try {
    outbox = await box.join(message.inbox);
    const answer: FriendMessage = { kind: "friend", action: "accept", from, inbox: link };
    if (!(await box.send({ outbox, code: encodeMessage(answer), line: mailLine(answer) }))) {
      throw new Error("That invite isn't good anymore. Ask for a new one.");
    }
  } catch (err) {
    await closeInboxes({ inbox });
    throw err;
  }
  const personId = await who();
  const before = await db.people.get(personId);
  await connect(personId, message.from, { inbox, outbox });
  await closeInboxes({ inbox: before?.inbox });
  return personId;
}

async function connect(
  personId: number,
  from: Sender,
  boxes: Pick<Person, "inbox" | "outbox">,
): Promise<void> {
  await linkSender(personId, from);
  await db.people.update(personId, {
    ...boxes,
    invite: undefined,
    blocked: undefined,
    hasApp: true,
    connectedAt: Date.now(),
  });
}

/** Tidying up iCloud. If it doesn't work, all that's left is an empty inbox. */
export async function closeInboxes({ inbox, outbox }: Pick<Person, "inbox" | "outbox">): Promise<void> {
  if (!inbox && !outbox) return;
  await nativeExtras()
    ?.mail.close({ inbox, outbox })
    .catch((err) => console.error(err));
}

/** Stop hearing from someone directly, or take back an invite. Their tab stays. */
export async function disconnect(personId: number): Promise<void> {
  const person = await db.people.get(personId);
  if (!person) return;
  await db.people.update(personId, {
    inbox: undefined,
    outbox: undefined,
    invite: undefined,
    connectedAt: undefined,
  });
  await db.mail.where("personId").equals(personId).delete();
  await closeInboxes(person);
}

export async function block(personId: number): Promise<void> {
  await db.people.update(personId, { blocked: true });
  await disconnect(personId);
}

export async function unblock(personId: number): Promise<void> {
  await db.people.update(personId, { blocked: undefined });
}

// ---------- Sending ----------

/** Put something in a connected friend's inbox. Throws with words fit to show;
 *  if they've disconnected, it also lets go of my end. */
export async function sendTo(person: Person, message: ShareMessage): Promise<void> {
  const sent = await mailbox().send({
    outbox: person.outbox!,
    code: encodeMessage(message),
    line: mailLine(message),
  });
  if (sent) return;
  await disconnect(person.id!);
  throw new Error(`${firstName(person.name)} isn't connected anymore. Send it as a link.`);
}

const DAY = 86_400_000;

export const nudgedLately = ({ nudgedAt }: Person): boolean =>
  nudgedAt !== undefined && Date.now() - nudgedAt < DAY;

export async function nudgeDirectly(
  person: Person,
  text: string,
  debtUid: string | undefined,
): Promise<void> {
  const settings = await getSettings();
  const nudge: NudgeMessage = {
    kind: "nudge",
    from: await me(),
    text,
    debtUid,
    pay: settings.myHandles,
  };
  await sendTo(person, nudge);
  await db.people.update(person.id!, { nudgedAt: Date.now() });
}

// ---------- Receiving ----------

/** Do what a message says, as far as that needs no answer from me. Resolves to
 *  where it can be seen, or nothing if it's waiting on a tap. */
async function apply(person: Person, message: ShareMessage): Promise<string | undefined> {
  /** The debt it's about, if it's one of ours and says who may talk about it. */
  const debtIOwe = async (uid: string) => {
    const debt = await findSharedDebt(uid);
    return debt?.personId === person.id && debt?.direction === "iOwe" ? debt : undefined;
  };
  switch (message.kind) {
    case "deal": {
      const deal = await db.deals.where("uid").equals(message.dealUid).first();
      if (deal && deal.personId !== person.id) return undefined;
      const received = await receiveDeal(message, person.id!);
      return received.ok ? `/deal/${received.dealId}` : undefined;
    }
    case "payment": {
      // Whether money arrived is only ever for the person owed to say.
      if (message.action === "sent") return undefined;
      const debt = await debtIOwe(message.debtUid);
      if (!debt || debt.currency !== message.currency) return undefined;
      await receivePaymentReply(debt, message);
      return `/debt/${debt.id}`;
    }
    case "close": {
      const debt = await debtIOwe(message.debtUid);
      if (!debt) return undefined;
      await receiveClose(debt, message);
      return `/debt/${debt.id}`;
    }
    case "picks": {
      if (message.participantId !== person.id) return undefined;
      const splitId = await receivePicks(message).catch(() => undefined);
      return splitId === undefined ? undefined : `/split/${splitId}`;
    }
    case "nudge": {
      const debt = message.debtUid ? await debtIOwe(message.debtUid) : undefined;
      // What I've written down about them stays; this only fills the gaps.
      const known = Object.entries(message.pay ?? {}).filter(([, value]) => value);
      if (known.length > 0) {
        await db.people.update(person.id!, {
          handles: { ...Object.fromEntries(known), ...person.handles },
        });
      }
      return debt ? `/debt/${debt.id}` : `/person/${person.id}`;
    }
    case "split":
    case "friend":
    case "trip":
      return undefined;
  }
}

/** Where things from this session went, for an alert tapped after its message
 *  was already taken in. */
const landed = new Map<string, string>();

/** Take in one piece of mail. False leaves it in the inbox for later. */
async function takeIn(person: Person, uid: string, code: string): Promise<boolean> {
  const message = decodeMessage(code);
  const row: Mail = { uid, personId: person.id!, code, at: Date.now() };
  // Sent twice, because their phone couldn't tell whether the first one made it.
  if (await db.mail.filter((m) => m.code === code && m.personId === person.id).count()) return true;
  if (message?.kind === "friend") {
    // Somebody took the invite. If that was who it's for, that's that.
    if (message.action !== "accept") return true;
    if (!(await comesFrom(person, message.from))) {
      await db.mail.add(row);
      return true;
    }
    await finishConnecting(person, message);
    row.path = `/person/${person.id}`;
  } else {
    // Not before I know who's writing.
    if (person.outbox === undefined) return false;
    if (message) {
      // Whoever connected always signs the same way. Anything else in their inbox
      // is them passing for somebody else.
      if (message.from.uid !== person.remoteUid) return true;
      row.path = await apply(person, message);
      if (message.kind === "nudge") {
        await db.mail
          .where("personId")
          .equals(person.id!)
          .filter((m) => decodeMessage(m.code)?.kind === "nudge")
          .delete();
      }
      // An offer is already at the top of Home, saying it's my move.
      if (message.kind === "deal" && message.action === "offer" && row.path) {
        landed.set(uid, row.path);
        return true;
      }
    }
  }
  if (row.path) landed.set(uid, row.path);
  await db.mail.add(row);
  return true;
}

async function finishConnecting(person: Person, message: FriendMessage): Promise<void> {
  const outbox = await mailbox().join(message.inbox);
  await connect(person.id!, message.from, { inbox: person.inbox, outbox });
}

async function readInboxes(): Promise<void> {
  const people = await db.people.filter((p) => p.inbox !== undefined).toArray();
  if (people.length === 0) return;
  const box = mailbox();
  const { mail, gone } = await box.read(
    people.map((p) => ({ inbox: p.inbox!, name: firstName(p.name) })),
  );
  const seen = new Map<string, string[]>();
  for (const { uid, inbox, code } of mail) {
    // Read again each time: the last one may have been their yes.
    const person = await db.people.get(people.find((p) => p.inbox === inbox)!.id!);
    if (person?.inbox !== inbox) continue;
    const had = (await db.mail.where("uid").equals(uid).count()) > 0;
    if (had || (await takeIn(person, uid, code))) {
      seen.set(inbox, [...(seen.get(inbox) ?? []), uid]);
    }
  }
  // Cleared only once it's safely on this phone.
  for (const [inbox, uids] of seen) await box.clear(inbox, uids);
  for (const inbox of gone) {
    await disconnect(people.find((p) => p.inbox === inbox)!.id!);
  }
}

/** One at a time, and never two for the price of one: a request that comes in
 *  halfway gets its own turn. */
let reading: Promise<void> = Promise.resolve();
export function collectMail(): Promise<void> {
  reading = reading.then(readInboxes).catch((err) => console.error(err));
  return reading;
}

export function useMail(personId?: number): Mail[] | undefined {
  return useLiveQuery(
    () =>
      personId === undefined
        ? db.mail.toArray()
        : db.mail.where("personId").equals(personId).toArray(),
    [personId],
  );
}

export const mailPath = ({ path, code }: Pick<Mail, "path" | "code">): string =>
  path ?? `/open/${code}`;

/** Where to go when an alert is tapped. */
export async function pathForAlert(uid: string): Promise<string | undefined> {
  await collectMail();
  const row = await db.mail.where("uid").equals(uid).first();
  return row ? mailPath(row) : landed.get(uid);
}

/** News is over once I've been to what it's about. */
export async function seenAt(path: string): Promise<void> {
  await db.mail.filter((m) => m.path === path).delete();
}

/** I've seen to it. */
export async function finishMail(code: string): Promise<void> {
  await db.mail.filter((m) => m.code === code).delete();
}

/** The person who took the invite turned out to be the right one after all. */
export async function yesItsThem(mail: Mail): Promise<void> {
  const person = await db.people.get(mail.personId);
  const message = decodeMessage(mail.code);
  if (!person || message?.kind !== "friend") return;
  await finishConnecting(person, message);
  await db.mail.delete(mail.id!);
  void collectMail();
}
