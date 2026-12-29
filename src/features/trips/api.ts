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
import { usePeople } from "../people/api";
import {
  expenseLedgerEntries,
  participantNetCents,
  settlementLedgerEntry,
  simplifyDebts,
  type LedgerEntry,
  type ParticipantNet,
  type SuggestedSettlement,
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
  const [expenses, settlements] = await Promise.all([
    db.tripExpenses.where("tripId").equals(tripId).toArray(),
    db.tripSettlements.where("tripId").equals(tripId).toArray(),
  ]);
  const entries: LedgerEntry[] = [];
  for (const e of expenses) {
    entries.push(...expenseLedgerEntries(e.paidByParticipantId, e.splits));
  }
  for (const s of settlements) {
    entries.push(settlementLedgerEntry(s));
  }
  return entries;
}

/** Every participant's net position within a trip (+ = owed to them). */
export function useTripParticipantNets(
  tripId: number | undefined,
): ParticipantNet[] | undefined {
  return useLiveQuery(async () => {
    if (tripId === undefined) return [];
    const trip = await db.trips.get(tripId);
    if (!trip) return [];
    const entries = await ledgerEntriesForTrip(tripId);
    return trip.participantIds.map((participantId) => ({
      participantId,
      netCents: participantNetCents(entries, participantId),
    }));
  }, [tripId]);
}

/** Minimum-transaction settle-up suggestions for a trip. */
export function useTripSuggestedSettlements(
  tripId: number | undefined,
): SuggestedSettlement[] | undefined {
  const nets = useTripParticipantNets(tripId);
  return nets ? simplifyDebts(nets) : undefined;
}

export interface TripActivity {
  expenses: TripExpense[];
  settlements: TripSettlement[];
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
    const [expenses, settlements] = await Promise.all([
      db.tripExpenses.where("tripId").equals(tripId).reverse().sortBy("date"),
      db.tripSettlements.where("tripId").equals(tripId).reverse().sortBy("date"),
    ]);
    return {
      expenses: expenses.filter(
        (e) =>
          e.paidByParticipantId === participantId ||
          e.splits.some((s) => s.participantId === participantId),
      ),
      settlements: settlements.filter(
        (s) => s.fromParticipantId === participantId || s.toParticipantId === participantId,
      ),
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

export async function updateTrip(id: number, patch: Partial<Trip>): Promise<void> {
  await db.trips.update(id, patch);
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
  const trip = await db.trips.get(tripId);
  if (!trip || trip.participantIds.includes(participantId)) return;
  await db.trips.update(tripId, {
    participantIds: [...trip.participantIds, participantId],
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
  await db.trips.update(tripId, {
    participantIds: trip.participantIds.filter((id) => id !== participantId),
  });
}

export async function deleteTrip(id: number): Promise<void> {
  await db.transaction(
    "rw",
    db.trips,
    db.tripExpenses,
    db.tripSettlements,
    db.receipts,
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

export async function addTripExpense(input: NewTripExpenseInput): Promise<number> {
  return db.tripExpenses.add({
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
  });
}

export async function updateTripExpense(
  id: number,
  patch: Partial<NewTripExpenseInput>,
): Promise<void> {
  const { description, ...rest } = patch;
  await db.tripExpenses.update(id, {
    ...rest,
    ...(description !== undefined ? { description: description.trim() } : {}),
  });
}

export async function deleteTripExpense(id: number): Promise<void> {
  await db.transaction("rw", db.tripExpenses, db.receipts, async () => {
    await db.receipts.where("tripExpenseId").equals(id).delete();
    await db.tripExpenses.delete(id);
  });
}

export async function addTripSettlement(
  tripId: number,
  fromParticipantId: number,
  toParticipantId: number,
  amountCents: number,
  date: number = Date.now(),
  note?: string,
): Promise<number> {
  return db.tripSettlements.add({
    tripId,
    fromParticipantId,
    toParticipantId,
    amountCents,
    date,
    note: note?.trim() || undefined,
    createdAt: Date.now(),
  });
}

export async function deleteTripSettlement(id: number): Promise<void> {
  await db.tripSettlements.delete(id);
}
