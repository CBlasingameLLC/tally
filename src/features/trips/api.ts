import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import {
  ME_ID,
  type SplitMode,
  type Trip,
  type TripExpense,
  type TripExpenseItem,
  type TripExpenseSplit,
  type TripSettlement,
} from "../../db/models";
import {
  isShared,
  MAX_MEMBERS,
  mayChange,
  mayRemovePayment,
  ownerOf,
  paymentCounts,
} from "../../lib/room";
import { unreadIn } from "../../lib/thread";
import { newUid } from "../../lib/uid";
import { usePeople } from "../people/api";
import { myMid, noteOut } from "./out";
import {
  expenseLedgerEntries,
  participantNetCents,
  settlementLedgerEntry,
  type LedgerEntry,
  type ParticipantNet,
} from "../../lib/tripSplit";

export interface ParticipantOption {
  id: number;
  name: string;
}

/** "Me" plus every tracked person — the option list for participant/payer
 *  pickers. ME_ID always sorts first. */
export function useParticipantOptions(): ParticipantOption[] | undefined {
  const people = usePeople();
  return useMemo(() => {
    if (!people) return undefined;
    return [
      { id: ME_ID, name: "Me" },
      ...people.map((p) => ({ id: p.id!, name: p.name })),
    ];
  }, [people]);
}

export function participantLabel(
  participantId: number,
  options: ParticipantOption[] | undefined,
): string {
  if (participantId === ME_ID) return "Me";
  return options?.find((o) => o.id === participantId)?.name ?? "Someone";
}

export function useTrips(): Trip[] | undefined {
  return useLiveQuery(() =>
    db.trips.orderBy("createdAt").reverse().toArray(),
  );
}

export function useTrip(id: number | undefined): Trip | undefined {
  return useLiveQuery(
    () => (id === undefined ? undefined : db.trips.get(id)),
    [id],
  );
}

export function useTripExpenses(
  tripId: number | undefined,
): TripExpense[] | undefined {
  return useLiveQuery(
    () =>
      tripId === undefined
        ? []
        : db.tripExpenses.where("tripId").equals(tripId).reverse().sortBy("date"),
    [tripId],
  );
}

export function useTripSettlements(
  tripId: number | undefined,
): TripSettlement[] | undefined {
  return useLiveQuery(
    () =>
      tripId === undefined
        ? []
        : db.tripSettlements.where("tripId").equals(tripId).reverse().sortBy("date"),
    [tripId],
  );
}

/** Every trip a person (or ME_ID) participates in. Used to fold trip
 *  balances into Home/Person views and to list a person's trips. */
export function useTripsForParticipant(
  participantId: number | undefined,
): Trip[] | undefined {
  return useLiveQuery(
    () =>
      participantId === undefined
        ? []
        : db.trips.where("participantIds").equals(participantId).toArray(),
    [participantId],
  );
}

/** Exported for balances.ts, which folds a participant's trip exposure into
 *  the app-wide Home/Person balance views. */
export async function ledgerEntriesForTrip(tripId: number): Promise<LedgerEntry[]> {
  const [trip, expenses, settlements] = await Promise.all([
    db.trips.get(tripId),
    db.tripExpenses.where("tripId").equals(tripId).toArray(),
    db.tripSettlements.where("tripId").equals(tripId).toArray(),
  ]);
  const entries: LedgerEntry[] = [];
  for (const e of expenses) {
    entries.push(...expenseLedgerEntries(e.paidByParticipantId, e.splits));
  }
  for (const s of settlements) {
    if (trip && paymentCounts(trip, s)) entries.push(settlementLedgerEntry(s));
  }
  return entries;
}

/** Every participant's net position within a trip (+ = owed to them). */
export async function tripNets(trip: Trip): Promise<ParticipantNet[]> {
  const entries = await ledgerEntriesForTrip(trip.id!);
  return trip.participantIds.map((participantId) => ({
    participantId,
    netCents: participantNetCents(entries, participantId),
  }));
}

export function useTripParticipantNets(
  tripId: number | undefined,
): ParticipantNet[] | undefined {
  return useLiveQuery(async () => {
    const trip = tripId === undefined ? undefined : await db.trips.get(tripId);
    return trip ? tripNets(trip) : [];
  }, [tripId]);
}

/** Payments someone says they made to me in a shared trip, which don't count
 *  until I say they reached me. */
export function useToConfirm(
  tripId?: number,
): { trip: Trip; payment: TripSettlement }[] | undefined {
  return useLiveQuery(async () => {
    const trips = await db.trips
      .filter((t) => t.members !== undefined && (tripId === undefined || t.id === tripId))
      .toArray();
    const waiting = await Promise.all(
      trips.map(async (trip) =>
        (await db.tripSettlements.where("tripId").equals(trip.id!).toArray())
          .filter((p) => p.toParticipantId === ME_ID && !paymentCounts(trip, p))
          .map((payment) => ({ trip, payment })),
      ),
    );
    return waiting.flat();
  }, [tripId]);
}

/** How much the others have done in a trip since I last looked at it. */
export function useUnread(tripId: number | undefined): number {
  return (
    useLiveQuery(async () => {
      const trip = tripId === undefined ? undefined : await db.trips.get(tripId);
      if (!trip?.members) return 0;
      const expenses = await db.tripExpenses.where("tripId").equals(tripId!).toArray();
      const payments = await db.tripSettlements.where("tripId").equals(tripId!).toArray();
      return unreadIn(trip, [...expenses, ...payments]);
    }, [tripId]) ?? 0
  );
}

/** I'm looking at it now. */
export async function markTripSeen(
  trip: Trip,
  rows: Pick<TripExpense, "sentAt">[],
): Promise<void> {
  const newest = Math.max(0, ...rows.map((r) => r.sentAt ?? 0));
  if (trip.members && newest > (trip.seenAt ?? 0)) {
    await db.trips.update(trip.id!, { seenAt: newest });
  }
}

export interface TripActivity {
  expenses: TripExpense[];
  /** `waiting`: whoever was owed hasn't said it reached them, so it doesn't
   *  count yet. */
  settlements: (TripSettlement & { waiting: boolean })[];
}

/** A participant's itemized activity within one trip — every expense they
 *  paid or had a share in, plus every settlement they sent/received. Used
 *  to surface "the debts present in a group" on that person's own profile,
 *  not just the net number. */
export function useTripActivityForParticipant(
  tripId: number | undefined,
  participantId: number | undefined,
): TripActivity | undefined {
  return useLiveQuery(async () => {
    if (tripId === undefined || participantId === undefined) {
      return { expenses: [], settlements: [] };
    }
    const [trip, expenses, settlements] = await Promise.all([
      db.trips.get(tripId),
      db.tripExpenses.where("tripId").equals(tripId).reverse().sortBy("date"),
      db.tripSettlements.where("tripId").equals(tripId).reverse().sortBy("date"),
    ]);
    return {
      expenses: expenses.filter(
        (e) =>
          e.paidByParticipantId === participantId ||
          e.splits.some((s) => s.participantId === participantId),
      ),
      settlements: settlements
        .filter((s) => s.fromParticipantId === participantId || s.toParticipantId === participantId)
        .map((s) => ({ ...s, waiting: !!trip && !paymentCounts(trip, s) })),
    };
  }, [tripId, participantId]);
}

export interface NewTripInput {
  name: string;
  note?: string;
  currency: string;
  participantIds: number[];
}

export async function addTrip(input: NewTripInput): Promise<number> {
  return db.trips.add({
    name: input.name.trim(),
    note: input.note?.trim() || undefined,
    currency: input.currency,
    participantIds: input.participantIds,
    status: "active",
    createdAt: Date.now(),
  });
}

/** Its name, its note, and who's in it are up to whoever started it. */
export const isMine = (trip: Trip): boolean => !ownerOf(trip.room);

export async function updateTrip(id: number, patch: Partial<Trip>): Promise<void> {
  await db.transaction("rw", db.trips, db.tripOut, async () => {
    const trip = await db.trips.get(id);
    if (!trip) return;
    await db.trips.update(id, patch);
    if (isShared(trip) && isMine(trip) && patch.name !== undefined && patch.name !== trip.name) {
      await noteOut(trip, trip.uid!, "roster");
    }
  });
}

export async function setTripStatus(
  id: number,
  status: Trip["status"],
): Promise<void> {
  await db.trips.update(id, { status });
}

export async function addTripParticipant(
  tripId: number,
  participantId: number,
): Promise<void> {
  await db.transaction("rw", db.trips, db.tripOut, db.people, async () => {
    const trip = await db.trips.get(tripId);
    if (!trip || trip.participantIds.includes(participantId)) return;
    const participantIds = [...trip.participantIds, participantId];
    if (!isShared(trip)) {
      await db.trips.update(tripId, { participantIds });
      return;
    }
    // In a shared one they also get an invite, once there's a way to send it.
    if (trip.members!.length >= MAX_MEMBERS) {
      throw new Error(`A shared group holds ${MAX_MEMBERS} people.`);
    }
    const name = (await db.people.get(participantId))?.name ?? "Someone";
    const old = trip.members!.find((m) => m.participantId === participantId);
    const members = old
      ? trip.members!.map((m) => (m === old ? { ...m, left: undefined, wanted: true } : m))
      : [...trip.members!, { mid: newUid(), participantId, name, wanted: true }];
    await db.trips.update(tripId, { participantIds, members });
    await noteOut(trip, trip.uid!, "roster");
  });
}

/** Whether someone paid for, shares in, or settled anything in a trip. */
export async function hasTripActivity(
  tripId: number,
  participantId: number,
): Promise<boolean> {
  const expenses = await db.tripExpenses.where("tripId").equals(tripId).toArray();
  if (
    expenses.some(
      (e) =>
        e.paidByParticipantId === participantId ||
        e.splits.some((s) => s.participantId === participantId),
    )
  ) {
    return true;
  }
  const settlements = await db.tripSettlements.where("tripId").equals(tripId).toArray();
  return settlements.some(
    (s) => s.fromParticipantId === participantId || s.toParticipantId === participantId,
  );
}

/** Remove a participant from a trip. Throws if they're part of any expense or
 *  settlement: the group's balances only add up with everyone in them. */
export async function removeTripParticipant(
  tripId: number,
  participantId: number,
): Promise<void> {
  const trip = await db.trips.get(tripId);
  if (!trip) return;
  if (await hasTripActivity(tripId, participantId)) {
    throw new Error(
      "They're part of this group's expenses or settlements. Edit or delete those first.",
    );
  }
  await db.transaction("rw", db.trips, db.tripOut, async () => {
    await db.trips.update(tripId, {
      participantIds: trip.participantIds.filter((id) => id !== participantId),
      members: trip.members?.map((m) =>
        m.participantId === participantId ? { ...m, left: true, wanted: undefined } : m,
      ),
    });
    if (isShared(trip)) await noteOut(trip, trip.uid!, "roster");
  });
}

export async function deleteTrip(id: number): Promise<void> {
  await db.transaction(
    "rw",
    db.trips,
    db.tripExpenses,
    db.tripSettlements,
    db.receipts,
    db.tripOut,
    async () => {
      const expenseIds = await db.tripExpenses
        .where("tripId")
        .equals(id)
        .primaryKeys();
      if (expenseIds.length > 0) {
        await db.receipts.where("tripExpenseId").anyOf(expenseIds).delete();
      }
      await db.tripExpenses.where("tripId").equals(id).delete();
      await db.tripSettlements.where("tripId").equals(id).delete();
      await db.tripOut.where("tripId").equals(id).delete();
      await db.trips.delete(id);
    },
  );
}

export interface NewTripExpenseInput {
  tripId: number;
  description: string;
  totalCents: number;
  paidByParticipantId: number;
  date: number;
  splitMode: SplitMode;
  splits: TripExpenseSplit[];
  items?: TripExpenseItem[];
  taxCents?: number;
  tipCents?: number;
  discountCents?: number;
}

const NOT_YOURS =
  "Only whoever added it, paid for it, or started the group can change that.";

/** A change to an expense or a payment, and word of it for the others if the
 *  trip is shared. */
function change<T>(tripId: number, work: (trip: Trip) => Promise<T>): Promise<T> {
  const tables = [db.trips, db.tripExpenses, db.tripSettlements, db.tripOut, db.receipts];
  return db.transaction("rw", tables, async () => {
    const trip = await db.trips.get(tripId);
    if (!trip) throw new Error("That group isn't there anymore.");
    return work(trip);
  });
}

export function addTripExpense(input: NewTripExpenseInput): Promise<number> {
  return change(input.tripId, async (trip) => {
    const signed = isShared(trip) ? { uid: newUid(), by: myMid(trip) } : {};
    const id = await db.tripExpenses.add({
      tripId: input.tripId,
      description: input.description.trim(),
      totalCents: input.totalCents,
      paidByParticipantId: input.paidByParticipantId,
      date: input.date,
      splitMode: input.splitMode,
      splits: input.splits,
      items: input.items,
      taxCents: input.taxCents,
      tipCents: input.tipCents,
      discountCents: input.discountCents,
      createdAt: Date.now(),
      ...signed,
    });
    if (signed.uid) await noteOut(trip, signed.uid, "expense");
    return id;
  });
}

export async function updateTripExpense(
  id: number,
  patch: Partial<NewTripExpenseInput>,
): Promise<void> {
  const expense = await db.tripExpenses.get(id);
  if (!expense) return;
  const { description, ...rest } = patch;
  await change(expense.tripId, async (trip) => {
    if (!mayChange(trip, expense, myMid(trip))) throw new Error(NOT_YOURS);
    await db.tripExpenses.update(id, {
      ...rest,
      ...(description !== undefined ? { description: description.trim() } : {}),
    });
    if (isShared(trip)) await noteOut(trip, expense.uid!, "expense", { expense });
  });
}

export async function deleteTripExpense(id: number): Promise<void> {
  const expense = await db.tripExpenses.get(id);
  if (!expense) return;
  await change(expense.tripId, async (trip) => {
    if (!mayChange(trip, expense, myMid(trip))) throw new Error(NOT_YOURS);
    await db.tripExpenses.delete(id);
    // In a shared trip its photo waits until it can't be undone (out.ts).
    if (isShared(trip)) await noteOut(trip, expense.uid!, "gone", { expense });
    else await db.receipts.where("tripExpenseId").equals(id).delete();
  });
}

export function addTripSettlement(
  tripId: number,
  fromParticipantId: number,
  toParticipantId: number,
  amountCents: number,
  date: number = Date.now(),
  note?: string,
): Promise<number> {
  return change(tripId, async (trip) => {
    const signed = isShared(trip) ? { uid: newUid(), by: myMid(trip) } : {};
    const id = await db.tripSettlements.add({
      tripId,
      fromParticipantId,
      toParticipantId,
      amountCents,
      date,
      note: note?.trim() || undefined,
      createdAt: Date.now(),
      ...signed,
    });
    if (signed.uid) await noteOut(trip, signed.uid, "paid");
    return id;
  });
}

/** It reached me. In a shared trip, that's what makes a payment count. */
export async function confirmTripSettlement(id: number): Promise<void> {
  const paid = await db.tripSettlements.get(id);
  if (!paid) return;
  await change(paid.tripId, async (trip) => {
    await db.tripSettlements.update(id, { gotAt: Date.now() });
    if (isShared(trip)) await noteOut(trip, paid.uid!, "got", { paid });
  });
}

/** Also how to say a payment never came. */
export async function deleteTripSettlement(id: number): Promise<void> {
  const paid = await db.tripSettlements.get(id);
  if (!paid) return;
  await change(paid.tripId, async (trip) => {
    if (!mayRemovePayment(trip, paid, myMid(trip))) throw new Error(NOT_YOURS);
    await db.tripSettlements.delete(id);
    if (isShared(trip)) await noteOut(trip, paid.uid!, "gone", { paid });
  });
}
