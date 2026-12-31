// What I've done in a shared trip that the others don't know about yet. It's on
// my phone the moment I do it, and in the trip's room a few seconds later
// (features/courier.ts), so it can be taken back until then.

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import {
  ME_ID,
  type Trip,
  type TripExpense,
  type TripOut,
  type TripSettlement,
} from "../../db/models";
import { nativeExtras, type RoomLetter, type Rooms } from "../../lib/platform";
import { decodeEntry, encodeEntry, entryWords, memberFor, type RoomEntry } from "../../lib/room";
import { newUid } from "../../lib/uid";
import { clip } from "../../lib/wire";

export function rooms(): Rooms {
  const extras = nativeExtras();
  if (!extras) throw new Error("Sharing a group works in the iPhone app.");
  return extras.rooms;
}

export const myMid = (trip: Pick<Trip, "members">): string | undefined =>
  memberFor(trip, ME_ID)?.mid;

type Before = TripOut["before"];

/** Note something down for the others. Call it in the same transaction as the
 *  change itself. */
export async function noteOut(
  trip: Trip,
  uid: string,
  kind: TripOut["kind"],
  before?: Before,
): Promise<void> {
  const news = { kind, key: newUid(), at: Date.now() };
  const waiting = await db.tripOut.where("uid").equals(uid).first();
  if (!waiting) await db.tripOut.add({ tripId: trip.id!, uid, before, ...news });
  // Added and taken off again before anyone heard about it.
  else if (kind === "gone" && !waiting.before) await db.tripOut.delete(waiting.id!);
  else await db.tripOut.update(waiting.id!, news);
}

/** Which expenses and payments have news that couldn't be delivered, by `uid`.
 *  `failed` is what the courier has given up on for now. */
export function useNotSent(tripId: number, failed: ReadonlySet<string>): ReadonlySet<string> {
  const waiting = useLiveQuery(
    () => db.tripOut.where("tripId").equals(tripId).toArray(),
    [tripId],
  );
  return new Set(waiting?.filter((o) => failed.has(o.key)).map((o) => o.uid));
}

/** Put it back how it was. Absent for the ones there's nothing to undo about. */
export function undoOut(item: TripOut): (() => Promise<void>) | undefined {
  if (item.kind === "roster" || item.kind === "hi") return undefined;
  return () =>
    db.transaction("rw", db.tripOut, db.tripExpenses, db.tripSettlements, db.receipts, async () => {
      // Somebody else may have changed it in the meantime.
      const now = await db.tripOut.get(item.id!);
      if (!now) return;
      await db.tripOut.delete(now.id!);
      if (now.before && "expense" in now.before) await db.tripExpenses.put(now.before.expense);
      else if (now.before) await db.tripSettlements.put(now.before.paid);
      else {
        await dropExpense(item.uid);
        await db.tripSettlements.where("uid").equals(item.uid).delete();
      }
    });
}

export async function dropExpense(uid: string): Promise<void> {
  const ids = await db.tripExpenses.where("uid").equals(uid).primaryKeys();
  await db.receipts.where("tripExpenseId").anyOf(ids).delete();
  await db.tripExpenses.bulkDelete(ids);
}

// ---------- Saying it ----------

export function expenseEntry(trip: Trip, e: TripExpense): RoomEntry {
  const mid = (participantId: number) => memberFor(trip, participantId)!.mid;
  return {
    kind: "expense",
    uid: e.uid!,
    what: clip(e.description, 120) || "Expense",
    cents: e.totalCents,
    paidBy: mid(e.paidByParticipantId),
    date: e.date,
    mode: e.splitMode,
    parts: e.splits.map((s) => ({ mid: mid(s.participantId), cents: s.amountCents })),
    // Free ones are left out. The shares above are what count.
    items: e.items
      ?.filter((i) => i.amountCents > 0)
      .map((i) => ({
        what: clip(i.description, 120) || "Item",
        cents: i.amountCents,
        mids: i.participantIds.map(mid),
      })),
    taxCents: e.taxCents,
    tipCents: e.tipCents,
    discountCents: e.discountCents,
  };
}

export function paidEntry(trip: Trip, s: TripSettlement): RoomEntry {
  return {
    kind: "paid",
    uid: s.uid!,
    from: memberFor(trip, s.fromParticipantId)!.mid,
    to: memberFor(trip, s.toParticipantId)!.mid,
    cents: s.amountCents,
    date: s.date,
    note: (s.note && clip(s.note, 280)) || undefined,
  };
}

export const rosterEntry = (trip: Trip): RoomEntry => ({
  kind: "roster",
  name: clip(trip.name, 120) || "Group",
  currency: trip.currency,
  members: trip.members!.map(({ mid, name, account, phone, left }) => ({
    mid,
    name: clip(name, 60) || "Someone",
    account,
    phone,
    ...(left && { left }),
  })),
});

export function letterFor(trip: Trip, entry: RoomEntry, key: string, before?: Before): RoomLetter {
  const code = encodeEntry(entry);
  // What the others couldn't read they'd leave out, and their numbers would
  // come out different from mine.
  if (!decodeEntry(code)) {
    const what = entry.kind === "expense" ? `"${entry.what}"` : "Something in this group";
    throw new Error(`${what} can't be shared. Check its amount and its date.`);
  }
  return {
    key,
    code,
    ...entryWords(entry, trip, myMid(trip)!, before),
  };
}

/** Leave one of them in the room. Throws if it couldn't, and resolves to false
 *  if there's no room to leave it in anymore. */
export async function sendOut(trip: Trip, item: TripOut): Promise<boolean> {
  const expense = await db.tripExpenses.where("uid").equals(item.uid).first();
  const payment = await db.tripSettlements.where("uid").equals(item.uid).first();
  const entry: RoomEntry | undefined =
    item.kind === "expense"
      ? expense && expenseEntry(trip, expense)
      : item.kind === "paid"
        ? payment && paidEntry(trip, payment)
        : item.kind === "roster"
          ? rosterEntry(trip)
          : item.kind === "hi"
            ? { kind: "hi" }
            : { kind: item.kind, uid: item.uid };
  if (!entry) return true;
  const sent = await rooms().post(trip.room!, [letterFor(trip, entry, item.key, item.before)]);
  if (!sent) return false;
  const sentAt = sent[item.key];

  await db.transaction(
    "rw",
    [db.trips, db.tripOut, db.tripExpenses, db.tripSettlements, db.receipts],
    async () => {
      const now = await db.tripOut.get(item.id!);
      if (now?.key === item.key) await db.tripOut.delete(now.id!);
      switch (item.kind) {
        case "expense":
        case "paid": {
          const sentRow =
            item.kind === "expense"
              ? { expense: { ...expense!, sentAt } }
              : { paid: { ...payment!, sentAt } };
          const table = item.kind === "expense" ? db.tripExpenses : db.tripSettlements;
          const still = (await table.where("uid").equals(item.uid).count()) > 0;
          if (item.kind === "expense") await db.tripExpenses.update(expense!.id!, { sentAt });
          else await db.tripSettlements.update(payment!.id!, { sentAt });
          // Changed or taken off while it was on its way. The others have it now,
          // so that's news as well.
          if (now && now.key !== item.key) await db.tripOut.update(now.id!, { before: sentRow });
          else if (!now && !still) await noteOut(trip, item.uid, "gone", sentRow);
          return;
        }
        case "gone":
          await dropReceipts(item);
          await db.trips
            .where("id")
            .equals(trip.id!)
            .modify((t) => {
              t.gone = [...(t.gone ?? []), item.uid];
            });
          return;
        case "hi":
          await db.trips
            .where("id")
            .equals(trip.id!)
            .modify((t) => {
              const me = memberFor(t, ME_ID);
              if (me) me.joinedAt = sentAt;
            });
          return;
        case "roster":
          await db.trips.update(trip.id!, { rosterAt: sentAt });
          return;
        case "got":
          return;
      }
    },
  );
  return true;
}

/** Its photo is kept while the expense can still come back. */
export async function dropReceipts({ before }: TripOut): Promise<void> {
  if (before && "expense" in before) {
    await db.receipts.where("tripExpenseId").equals(before.expense.id!).delete();
  }
}
