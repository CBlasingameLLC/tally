// Trips we all share. Whoever starts one keeps its room in their iCloud and
// hands out the keys; from then on, anyone in it can add what they paid for and
// it's on everybody's phone. The rules about who may say what are lib/room.ts.
//
// This is my copy. What I do goes in it at once and is sent later (out.ts); what
// the others did is taken in here, over and over if need be, and always comes to
// the same thing.

import { db, getSettings } from "../../db/db";
import {
  ME_ID,
  type Person,
  type Trip,
  type TripExpense,
  type TripMember,
  type TripSettlement,
} from "../../db/models";
import { listNames } from "../../lib/format";
import type { TripMessage } from "../../lib/messages";
import { nativeExtras, type RoomPage } from "../../lib/platform";
import {
  decodeEntry,
  isShared,
  mayChange,
  mayRemovePayment,
  memberFor,
  ownerOf,
  speaker,
  type ExpenseEntry,
  type PaidEntry,
  type RoomEntry,
  type RosterEntry,
} from "../../lib/room";
import { newUid } from "../../lib/uid";
import { firstName, sameFirstName } from "../../lib/who";
import { mySender } from "../identity";
import { isConnected, sendTo } from "../mail";
import {
  dropExpense,
  dropReceipts,
  expenseEntry,
  letterFor,
  myMid,
  noteOut,
  paidEntry,
  rooms,
  rosterEntry,
} from "./out";

const TABLES = [
  db.trips,
  db.tripExpenses,
  db.tripSettlements,
  db.tripOut,
  db.receipts,
  db.people,
];

/** iCloud takes a few hundred at a time. */
const AT_ONCE = 200;

// ---------- Starting one ----------

/** Open a trip up to everyone in it. What's in it so far goes in the room first,
 *  then whoever I'm connected with gets their invite. The rest get theirs once
 *  we've connected. */
export async function shareTrip(tripId: number): Promise<void> {
  const trip = await db.trips.get(tripId);
  if (!trip || isShared(trip)) return;
  const sender = mySender(await getSettings());
  if (!sender) throw new Error("Say what friends should call you first.");
  if (!trip.participantIds.includes(ME_ID)) throw new Error("Add yourself to the group first.");

  const uid = trip.uid ?? newUid();
  const room = `trip-${uid}`;
  const members: TripMember[] = [];
  for (const participantId of trip.participantIds) {
    const mid = memberFor(trip, participantId)?.mid ?? newUid();
    if (participantId === ME_ID) {
      members.push({ mid, participantId, name: sender.name, phone: sender.uid });
      continue;
    }
    const person = await db.people.get(participantId);
    members.push({ mid, participantId, name: person?.name ?? "Someone", wanted: true });
  }
  const host = members.find((m) => m.participantId === ME_ID)!.mid;
  const shared: Trip = { ...trip, uid, room, members, host, ended: undefined, cursor: undefined };

  const mine = <T extends TripExpense | TripSettlement>(row: T): T => ({
    ...row,
    uid: row.uid ?? newUid(),
    by: row.by ?? host,
  });
  const expenses = (await db.tripExpenses.where("tripId").equals(tripId).toArray()).map(mine);
  const payments = (await db.tripSettlements.where("tripId").equals(tripId).toArray()).map(mine);
  // Nobody's there yet, so no alerts.
  const letters = [
    rosterEntry(shared),
    ...expenses.map((e) => expenseEntry(shared, e)),
    ...payments.map((p) => paidEntry(shared, p)),
  ].map((entry) => {
    const { key, code } = letterFor(shared, entry, newUid());
    return { key, code, uid: "uid" in entry ? entry.uid : uid };
  });

  await rooms().open({ room, name: trip.name });
  const sentAt: Record<string, number> = {};
  try {
    for (let i = 0; i < letters.length; i += AT_ONCE) {
      const some = letters.slice(i, i + AT_ONCE);
      const sent = await rooms().post(room, some.map(({ key, code }) => ({ key, code })));
      if (!sent) throw new Error("iCloud didn't open the group. Try again.");
      for (const letter of some) sentAt[letter.uid] = sent[letter.key];
    }
  } catch (err) {
    await rooms().close(room).catch(console.error);
    throw err;
  }
  await db.transaction("rw", TABLES, async () => {
    await db.trips.put({ ...shared, rosterAt: sentAt[uid] });
    for (const e of expenses) {
      await db.tripExpenses.update(e.id!, { uid: e.uid, by: e.by, sentAt: sentAt[e.uid!] });
    }
    for (const p of payments) {
      await db.tripSettlements.update(p.id!, { uid: p.uid, by: p.by, sentAt: sentAt[p.uid!] });
    }
  });
  await sendInvites();
}

/** Let in whoever's wanted and connected with me. Only ever people I put in the
 *  trip after I chose to share it. What doesn't work is tried again next time. */
export function sendInvites(): Promise<void> {
  inviting = inviting.then(inviteWanted).catch((err) => console.error(err));
  return inviting;
}
let inviting: Promise<void> = Promise.resolve();

async function inviteWanted(): Promise<void> {
  const from = mySender(await getSettings());
  if (!from) return;
  for (const { id } of await db.trips.filter((t) => t.members?.some((m) => m.wanted) === true).toArray()) {
    const ready: { mid: string; person: Person }[] = [];
    let trip = (await db.trips.get(id!))!;
    if (!trip.room) continue;
    for (const m of trip.members!) {
      const person = m.wanted ? await db.people.get(m.participantId) : undefined;
      if (person && isConnected(person) && !person.blocked) ready.push({ mid: m.mid, person });
    }
    if (ready.length === 0) continue;

    // First the list says whose word is whose, so nothing they do gets missed.
    const known = (m: TripMember): TripMember => {
      const person = ready.find((r) => r.mid === m.mid)?.person;
      return person
        ? { ...m, account: ownerOf(person.outbox), phone: person.remoteUid, left: undefined }
        : m;
    };
    trip = { ...trip, members: trip.members!.map(known) };
    const key = newUid();
    const sent = await rooms().post(trip.room!, [{ key, code: letterFor(trip, rosterEntry(trip), key).code }]);
    if (!sent) {
      await endSharing(trip.id!, "closed");
      continue;
    }
    await changeMembers(trip.id!, known);

    const { members, name, currency } = rosterEntry(trip) as Extract<RoomEntry, { kind: "roster" }>;
    for (const { mid, person } of ready) {
      let { invite, guest } = trip.members!.find((m) => m.mid === mid)!;
      try {
        if (!invite) {
          const made = await rooms().letIn(trip.room!);
          ({ link: invite, guest } = made);
          await changeMembers(trip.id!, (m) => (m.mid === mid ? { ...m, invite, guest } : m));
        }
        await sendTo(person, { kind: "trip", from, tripUid: trip.uid!, name, currency, mid, members, room: invite });
        await changeMembers(trip.id!, (m) =>
          m.mid === mid ? { ...m, invite: undefined, wanted: undefined, invitedAt: Date.now() } : m,
        );
      } catch (err) {
        console.error(err);
      }
    }
  }
}

async function changeMembers(
  tripId: number,
  change: (member: TripMember) => TripMember,
): Promise<void> {
  await db.trips
    .where("id")
    .equals(tripId)
    .modify((t) => {
      t.members = t.members?.map(change);
    });
}

/** Send somebody's invite now, and say so if it doesn't go. */
export async function inviteNow(tripId: number, mid: string): Promise<void> {
  await sendInvites();
  const member = (await db.trips.get(tripId))?.members?.find((m) => m.mid === mid);
  if (member?.wanted) throw new Error("The invite didn't go through. Try again in a bit.");
}

/** Ask somebody in the trip again: they never got in, or they left. */
export async function inviteAgain(trip: Trip, mid: string): Promise<void> {
  const guest = trip.members?.find((m) => m.mid === mid)?.guest;
  await changeMembers(trip.id!, (m) =>
    m.mid === mid
      ? { ...m, wanted: true, invite: undefined, guest: undefined, invitedAt: undefined, joinedAt: undefined }
      : m,
  );
  if (guest) await rooms().shutOut({ room: trip.room!, guest }).catch(console.error);
  await inviteNow(trip.id!, mid);
}

/** Take somebody out of my trip. What they were part of still counts. */
export async function takeOut(trip: Trip, mid: string): Promise<void> {
  const member = trip.members?.find((m) => m.mid === mid);
  if (!member) return;
  if (member.guest) await rooms().shutOut({ room: trip.room!, guest: member.guest });
  await db.transaction("rw", TABLES, async () => {
    await changeMembers(trip.id!, (m) =>
      m.mid === mid
        ? { ...m, left: true, wanted: undefined, invite: undefined, guest: undefined, invitedAt: undefined }
        : m,
    );
    await whoIsIn(trip.id!);
    await noteOut(trip, trip.uid!, "roster");
  });
}

// ---------- Joining one ----------

export interface Acquaintance {
  mid: string;
  name: string;
  /** Someone I know, for sure. */
  person?: Person;
  /** Someone I know by the same first name, who may or may not be them. */
  maybe?: Person;
}

/** Who the others in the trip are to me. */
export async function whoIsWho(message: TripMessage, sender: Person): Promise<Acquaintance[]> {
  const people = await db.people.toArray();
  return message.members
    .filter((m) => m.mid !== message.mid && !m.left)
    .map(({ mid, name, account, phone }) => {
      const person =
        phone === message.from.uid
          ? sender
          : people.find(
              (p) =>
                (account !== undefined && ownerOf(p.outbox) === account) ||
                (phone !== undefined && p.remoteUid === phone),
            );
      const maybe = people.find(
        (p) => p.remoteUid === undefined && p.outbox === undefined && sameFirstName(p.name, name),
      );
      return { mid, name, person, maybe: person ? undefined : maybe };
    });
}

/** Take the key and go in. `same` says which of them I already have on my list.
 *  Resolves to the trip on this phone. */
export async function joinTrip(
  message: TripMessage,
  sender: Person,
  same: ReadonlyMap<string, number> = new Map(),
): Promise<number> {
  const extras = nativeExtras();
  if (!extras) throw new Error("Sharing a group works in the iPhone app.");
  const room = await extras.mail.join(message.room);
  // Their trip, in their iCloud, or it's not what it says it is.
  if (room.split("|")[0] !== `trip-${message.tripUid}` || ownerOf(room) !== ownerOf(sender.outbox)) {
    await rooms().close(room).catch(console.error);
    throw new Error(`That isn't ${firstName(sender.name)}'s group. Ask for a new invite.`);
  }
  const host = message.members.find((m) => m.phone === message.from.uid)?.mid;
  const [page] = await rooms().read([{ room, name: message.name }]);
  if (!host || !page || page.gone) throw new Error("That group isn't there anymore.");

  const known = new Map(same);
  for (const { mid, person } of await whoIsWho(message, sender)) {
    if (person) known.set(mid, person.id!);
  }
  known.set(message.mid, ME_ID);

  return db.transaction("rw", TABLES, async () => {
    const old = await db.trips.where("uid").equals(message.tripUid).first();
    const { name, currency } = message;
    const id = await db.trips.put({
      status: "active",
      createdAt: Date.now(),
      participantIds: [],
      ...old,
      uid: message.tripUid,
      name,
      currency,
      room,
      host,
      gone: undefined,
      ended: undefined,
      rosterAt: undefined,
      // Back in after leaving. The ones who said hello before still have.
      members: old?.members?.map((m) => ({ ...m, joinedAt: undefined, left: undefined })),
    });
    // What the room says about each of these goes. What it doesn't know, I put
    // there myself while I was out of it.
    const expenses = () => db.tripExpenses.where("tripId").equals(id);
    const payments = () => db.tripSettlements.where("tripId").equals(id);
    await expenses().modify({ sentAt: 0 });
    await payments().modify({ sentAt: 0, gotAt: undefined });
    await db.tripOut.where("tripId").equals(id).delete();
    await setRoster(id, { name, currency, members: message.members }, 0, known);
    await takeIn(id, page);
    const mine = await expenses()
      .filter((e) => e.sentAt === 0)
      .primaryKeys();
    await db.receipts.where("tripExpenseId").anyOf(mine).delete();
    await db.tripExpenses.bulkDelete(mine);
    await payments()
      .filter((p) => p.sentAt === 0)
      .delete();
    const trip = (await db.trips.get(id))!;
    await db.trips.update(id, { seenAt: Math.max(0, ...page.letters.map((l) => l.at)) });
    await noteOut(trip, message.tripUid, "hi");
    return id;
  });
}

/** Somebody the trip brought along turned out to be on my list already. */
export async function thisIs(tripId: number, mid: string, personId: number): Promise<void> {
  await db.transaction("rw", [...TABLES, db.debts, db.deals, db.favors, db.repeats, db.splits, db.mail], async () => {
    const trip = await db.trips.get(tripId);
    const was = trip?.members?.find((m) => m.mid === mid)?.participantId;
    if (!trip || was === undefined || was === ME_ID || was === personId) return;
    if (memberFor(trip, personId)) throw new Error("They're already someone else in this group.");
    const swap = (id: number) => (id === was ? personId : id);
    const expense = (e: TripExpense): TripExpense => ({
      ...e,
      paidByParticipantId: swap(e.paidByParticipantId),
      splits: e.splits.map((s) => ({ ...s, participantId: swap(s.participantId) })),
      items: e.items?.map((i) => ({ ...i, participantIds: i.participantIds.map(swap) })),
    });
    const paid = (s: TripSettlement): TripSettlement => ({
      ...s,
      fromParticipantId: swap(s.fromParticipantId),
      toParticipantId: swap(s.toParticipantId),
    });
    await db.trips.update(tripId, {
      participantIds: trip.participantIds.map(swap),
      members: trip.members!.map((m) => ({ ...m, participantId: swap(m.participantId) })),
    });
    const expenses = await db.tripExpenses.where("tripId").equals(tripId).toArray();
    await db.tripExpenses.bulkPut(expenses.map(expense));
    const payments = await db.tripSettlements.where("tripId").equals(tripId).toArray();
    await db.tripSettlements.bulkPut(payments.map(paid));
    for (const out of await db.tripOut.where("tripId").equals(tripId).toArray()) {
      if (!out.before) continue;
      const before =
        "expense" in out.before
          ? { expense: expense(out.before.expense) }
          : { paid: paid(out.before.paid) };
      await db.tripOut.update(out.id!, { before });
    }
    if (await isOnlyAName(was)) await db.people.delete(was);
  });
}

/** Whether anything at all hangs on this person. */
async function isOnlyAName(personId: number): Promise<boolean> {
  const person = await db.people.get(personId);
  if (!person || person.outbox || person.inbox || person.note || person.handles) return false;
  const tied = await Promise.all([
    db.trips.where("participantIds").equals(personId).count(),
    db.debts.where("personId").equals(personId).count(),
    db.deals.where("personId").equals(personId).count(),
    db.favors.where("personId").equals(personId).count(),
    db.repeats.where("personId").equals(personId).count(),
    db.mail.where("personId").equals(personId).count(),
    db.splits.filter((s) => s.participantIds.includes(personId)).count(),
  ]);
  return tied.every((n) => n === 0);
}

// ---------- Leaving ----------

/** Out of someone else's trip, or the end of mine. Everyone keeps their copy. */
export async function leaveTrip(trip: Trip): Promise<void> {
  const room = trip.room;
  if (!room) return;
  if (ownerOf(room)) {
    const key = newUid();
    await rooms().post(room, [{ key, code: letterFor(trip, { kind: "bye" }, key).code }]);
  }
  await rooms().close(room);
  await endSharing(trip.id!, "left");
}

async function endSharing(tripId: number, ended: Trip["ended"]): Promise<void> {
  await db.transaction("rw", TABLES, async () => {
    for (const out of await db.tripOut.where("tripId").equals(tripId).toArray()) {
      if (out.kind === "gone") await dropReceipts(out);
    }
    await db.tripOut.where("tripId").equals(tripId).delete();
    await db.trips.update(tripId, { room: undefined, cursor: undefined, ended });
  });
}

/** The room was gone when I went to leave something in it. */
export const roomIsGone = (tripId: number): Promise<void> => endSharing(tripId, "closed");

const sharedWith = (personId: number): Promise<Trip[]> =>
  db.trips
    .where("participantIds")
    .equals(personId)
    .filter((t) => isShared(t))
    .toArray();

/** What blocking someone would do to the trips we share, in words, so there are
 *  no surprises. */
export async function stepOutPlan(personId: number): Promise<string[]> {
  const mine: string[] = [];
  const theirs: string[] = [];
  const others: string[] = [];
  for (const trip of await sharedWith(personId)) {
    const isHost = memberFor(trip, personId)?.mid === trip.host;
    (isHost ? theirs : ownerOf(trip.room) ? others : mine).push(trip.name);
  }
  return [
    ...(mine.length > 0 ? [`They'll be out of ${listNames(mine)}.`] : []),
    ...(theirs.length > 0 ? [`You'll leave ${listNames(theirs)}.`] : []),
    ...(others.length > 0
      ? [`You'll both still be in ${listNames(others)}, since someone else started it.`]
      : []),
  ];
}

/** I've blocked someone. They're out of my trips, and I'm out of theirs. In
 *  somebody else's we're both still guests. */
export async function stepAwayFrom(personId: number): Promise<void> {
  for (const trip of await sharedWith(personId)) {
    const { mid } = memberFor(trip, personId)!;
    if (mid === trip.host) await leaveTrip(trip);
    else if (!ownerOf(trip.room)) await takeOut(trip, mid);
  }
}

// ---------- Reading ----------

async function readRooms(): Promise<void> {
  if (!nativeExtras()) return;
  const trips = await db.trips.filter((t) => t.room !== undefined).toArray();
  if (trips.length > 0) {
    const pages = await rooms().read(
      trips.map(({ room, name, cursor }) => ({ room: room!, name, since: cursor })),
    );
    for (const page of pages) {
      const { id } = trips.find((t) => t.room === page.room)!;
      if (page.gone) await endSharing(id!, "closed");
      else {
        // Dexie only keeps the transaction open for a function marked async.
        await db.transaction("rw", TABLES, async () => takeIn(id!, page));
      }
    }
  }
  await sendInvites();
}

let reading: Promise<void> = Promise.resolve();
/** Catch up with every shared trip. */
export function collectRooms(): Promise<void> {
  reading = reading.then(readRooms).catch((err) => console.error(err));
  return reading;
}

/** Take in what's been left in a room. Runs inside a transaction. */
async function takeIn(tripId: number, { room, letters, since }: RoomPage): Promise<void> {
  const trip = await db.trips.get(tripId);
  // Left it while this was on its way.
  if (trip?.room !== room) return;
  const read = letters
    .map((l) => ({ ...l, entry: decodeEntry(l.code) }))
    // As it happened. Whoever is on the list had to be on it before they could do
    // anything, so of two at the same moment, the list goes first.
    .sort(
      (a, b) =>
        a.at - b.at || Number(b.entry?.kind === "roster") - Number(a.entry?.kind === "roster"),
    );
  for (const { entry, by, at } of read) {
    if (entry?.kind === "roster") {
      const fromHost = by === "me" ? !ownerOf(room) : by === ownerOf(room);
      if (fromHost) await setRoster(tripId, entry, at);
    } else if (entry) await takeInOne(tripId, entry, by, at);
  }
  await whoIsIn(tripId);
  await db.trips.update(tripId, { cursor: since });
}

async function takeInOne(
  tripId: number,
  entry: Exclude<RoomEntry, { kind: "roster" }>,
  account: string,
  at: number,
): Promise<void> {
  const trip = (await db.trips.get(tripId))!;
  const by = speaker(trip, account, myMid(trip))?.mid;
  if (!by) return;
  if (entry.kind === "hi" || entry.kind === "bye") {
    const hello = entry.kind === "hi";
    await changeMembers(tripId, (m) =>
      m.mid === by ? { ...m, left: !hello, joinedAt: hello ? at : m.joinedAt } : m,
    );
    return;
  }

  const waiting = await db.tripOut.where("uid").equals(entry.uid).first();
  const row = async <T extends { tripId: number }>(found: Promise<T | undefined>) => {
    const it = await found;
    return it?.tripId === tripId ? it : undefined;
  };
  const expense = await row(db.tripExpenses.where("uid").equals(entry.uid).first());
  const payment = await row(db.tripSettlements.where("uid").equals(entry.uid).first());
  // The last version everyone had. Mine may be ahead of it.
  const before = waiting?.before;
  const oldExpense = before ? ("expense" in before ? before.expense : undefined) : expense;
  const oldPayment = before ? ("paid" in before ? before.paid : undefined) : payment;

  switch (entry.kind) {
    case "expense": {
      if (trip.gone?.includes(entry.uid) || oldPayment) return;
      if (oldExpense && !mayChange(trip, oldExpense, by)) return;
      if (oldExpense && (oldExpense.sentAt ?? 0) >= at) return;
      const values = expenseFrom(trip, entry);
      if (!values) return;
      const id = (oldExpense ?? expense)?.id;
      const next = { createdAt: at, by, ...oldExpense, ...values, sentAt: at, ...(id && { id }) };
      // What I've done to it since is newer, so that stays. This is what Undo
      // goes back to.
      if (waiting) await db.tripOut.update(waiting.id!, { before: { expense: next } });
      else await db.tripExpenses.put(next);
      await wakeUp(trip);
      return;
    }
    case "paid": {
      if (trip.gone?.includes(entry.uid) || oldExpense) return;
      // Written once. Another amount is another payment, or it could change after
      // they said they got it.
      if (oldPayment?.sentAt) return;
      const values = paymentFrom(trip, entry);
      if (!values) return;
      const id = (oldPayment ?? payment)?.id;
      const next = { createdAt: at, by, ...oldPayment, ...values, sentAt: at, ...(id && { id }) };
      if (waiting) await db.tripOut.update(waiting.id!, { before: { paid: next } });
      else await db.tripSettlements.put(next);
      await wakeUp(trip);
      return;
    }
    case "got": {
      if (!oldPayment || memberFor(trip, oldPayment.toParticipantId)?.mid !== by) return;
      const next = { ...oldPayment, gotAt: at };
      if (waiting) await db.tripOut.update(waiting.id!, { before: { paid: next } });
      if (payment) await db.tripSettlements.update(payment.id!, { gotAt: at });
      return;
    }
    case "gone": {
      const may = oldExpense
        ? mayChange(trip, oldExpense, by)
        : oldPayment
          ? mayRemovePayment(trip, oldPayment, by)
          : false;
      if (!may) return;
      if (waiting) {
        await dropReceipts(waiting);
        await db.tripOut.delete(waiting.id!);
      }
      await dropExpense(entry.uid);
      await db.tripSettlements.where("uid").equals(entry.uid).delete();
      await db.trips.update(tripId, { gone: [...(trip.gone ?? []), entry.uid] });
      return;
    }
  }
}

/** I'd put it away, and somebody isn't done with it. */
async function wakeUp({ id, status }: Trip): Promise<void> {
  if (status === "settled") await db.trips.update(id!, { status: "active" });
}

/** On this phone's terms. Nothing if it's about someone who isn't in the trip. */
function expenseFrom(trip: Trip, e: ExpenseEntry): Omit<TripExpense, "id" | "createdAt"> | null {
  const ids = new Map(trip.members!.map((m) => [m.mid, m.participantId]));
  const everyone = [e.paidBy, ...e.parts.map((p) => p.mid), ...(e.items ?? []).flatMap((i) => i.mids)];
  if (everyone.some((mid) => !ids.has(mid))) return null;
  return {
    tripId: trip.id!,
    uid: e.uid,
    description: e.what,
    totalCents: e.cents,
    paidByParticipantId: ids.get(e.paidBy)!,
    date: e.date,
    splitMode: e.mode,
    splits: e.parts.map((p) => ({ participantId: ids.get(p.mid)!, amountCents: p.cents })),
    items: e.items?.map((i) => ({
      description: i.what,
      amountCents: i.cents,
      participantIds: i.mids.map((mid) => ids.get(mid)!),
    })),
    taxCents: e.taxCents,
    tipCents: e.tipCents,
    discountCents: e.discountCents,
  };
}

function paymentFrom(trip: Trip, p: PaidEntry): Omit<TripSettlement, "id" | "createdAt"> | null {
  const ids = new Map(trip.members!.map((m) => [m.mid, m.participantId]));
  const from = ids.get(p.from);
  const to = ids.get(p.to);
  if (from === undefined || to === undefined) return null;
  return {
    tripId: trip.id!,
    uid: p.uid,
    fromParticipantId: from,
    toParticipantId: to,
    amountCents: p.cents,
    date: p.date,
    note: p.note,
  };
}

/** Who's in the trip, from the one person who decides. */
async function setRoster(
  tripId: number,
  { name, currency, members }: { name: string; currency: string; members: RosterEntry[] },
  at: number,
  known: ReadonlyMap<string, number> = new Map(),
): Promise<void> {
  const trip = (await db.trips.get(tripId))!;
  if (trip.rosterAt !== undefined && trip.rosterAt >= at) return;
  if (!ownerOf(trip.room)) {
    // My own list, come back to me. What's on this phone is never older.
    await db.trips.update(tripId, { rosterAt: at });
    return;
  }
  const next: TripMember[] = [];
  for (const m of members) {
    const old = trip.members?.find((o) => o.mid === m.mid);
    const participantId = known.get(m.mid) ?? old?.participantId ?? (await meet(m, trip));
    next.push({ ...old, ...m, left: m.left ?? old?.left, participantId });
  }
  // Someone who isn't on it stays, too. It may be an old list from before they
  // came. Whoever has gone is marked as `left`, and never missing, because an
  // expense they're part of can turn up at any time.
  next.push(...(trip.members ?? []).filter((o) => !next.some((m) => m.mid === o.mid)));
  await db.trips.update(tripId, { name, currency, members: next, rosterAt: at });
}

/** Somebody new, or somebody I know by their phone or their iCloud. */
async function meet({ name, account, phone }: RosterEntry, trip: Trip): Promise<number> {
  const people = await db.people.toArray();
  const known = people.find(
    (p) =>
      !memberFor(trip, p.id!) &&
      ((account !== undefined && ownerOf(p.outbox) === account) ||
        (phone !== undefined && p.remoteUid === phone)),
  );
  if (known) return known.id!;
  const taken = people.some((p) => sameFirstName(p.name, name));
  return db.people.add({
    name: taken ? `${name} (${trip.name})` : name,
    hasApp: account !== undefined,
    createdAt: Date.now(),
  });
}

/** Everyone who's in the trip or still part of its math. */
async function whoIsIn(tripId: number): Promise<void> {
  const trip = (await db.trips.get(tripId))!;
  const expenses = await db.tripExpenses.where("tripId").equals(tripId).toArray();
  const payments = await db.tripSettlements.where("tripId").equals(tripId).toArray();
  const counted = new Set([
    ...expenses.flatMap((e) => [e.paidByParticipantId, ...e.splits.map((s) => s.participantId)]),
    ...payments.flatMap((p) => [p.fromParticipantId, p.toParticipantId]),
  ]);
  await db.trips.update(tripId, {
    participantIds: trip
      .members!.filter((m) => !m.left || counted.has(m.participantId))
      .map((m) => m.participantId),
  });
}
