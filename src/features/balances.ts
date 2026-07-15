import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import { ME_ID, type Debt } from "../db/models";
import { accruedInterestCents, debtBalanceCents } from "../lib/finance";
import { ledgerEntriesForTrip } from "./trips/api";
import { pairwiseNetCents, participantNetCents } from "../lib/tripSplit";

/**
 * Outstanding balance of a single debt as of `asOf`, in cents:
 * principal + accrued interest − payments so far. Always the gross amount
 * (direction is applied by the caller when netting).
 */
export function debtOutstandingCents(
  debt: Debt,
  paymentsTotalCents: number,
  asOf: number = Date.now(),
): number {
  const accrued = accruedInterestCents(
    debt.principalCents,
    {
      type: debt.interestType,
      annualRate: debt.interestRate,
      compoundPeriodsPerYear: debt.compoundPeriodsPerYear,
    },
    debt.openedAt,
    asOf,
  );
  return debtBalanceCents(debt.principalCents, accrued, paymentsTotalCents);
}

/** Signed contribution of a debt to a net position (+ = they owe me). */
export function signedBalanceCents(
  debt: Debt,
  paymentsTotalCents: number,
  asOf: number = Date.now(),
): number {
  const outstanding = debtOutstandingCents(debt, paymentsTotalCents, asOf);
  return debt.direction === "owedToMe" ? outstanding : -outstanding;
}

async function paymentsTotalFor(debtId: number): Promise<number> {
  const payments = await db.payments.where("debtId").equals(debtId).toArray();
  return payments.reduce((sum, p) => sum + p.amountCents, 0);
}

/** My (ME_ID's) net position across every trip I'm a participant in. Trips I
 *  don't participate in never contribute here — that's the point of ME_ID
 *  being optional. */
async function myTripsNetCents(): Promise<number> {
  const trips = await db.trips.where("participantIds").equals(ME_ID).toArray();
  let net = 0;
  for (const trip of trips) {
    const entries = await ledgerEntriesForTrip(trip.id!);
    net += participantNetCents(entries, ME_ID);
  }
  return net;
}

/** My net position with one specific person across every trip we both share. */
async function myTripsNetCentsWithPerson(personId: number): Promise<number> {
  const trips = await db.trips.where("participantIds").equals(ME_ID).toArray();
  let net = 0;
  for (const trip of trips) {
    if (!trip.participantIds.includes(personId)) continue;
    const entries = await ledgerEntriesForTrip(trip.id!);
    net += pairwiseNetCents(entries, ME_ID, personId);
  }
  return net;
}

/** Net position with one person, in cents (+ = they owe me). Includes direct
 *  1:1 debts plus our shared-trip net. Live. */
export function usePersonNetCents(
  personId: number | undefined,
): number | undefined {
  return useLiveQuery(async () => {
    if (personId === undefined) return 0;
    const debts = await db.debts.where("personId").equals(personId).toArray();
    let net = 0;
    for (const debt of debts) {
      if (debt.status === "settled") continue;
      const total = await paymentsTotalFor(debt.id!);
      net += signedBalanceCents(debt, total);
    }
    net += await myTripsNetCentsWithPerson(personId);
    return net;
  }, [personId]);
}

export interface TripContribution {
  tripId: number;
  tripName: string;
  netCents: number;
}

/** Breakdown of a person's balance into "Direct" (1:1 debts) plus one entry
 *  per shared trip, so combined numbers stay traceable instead of silently
 *  merging. Used on PersonPage. */
export function usePersonBalanceBreakdown(
  personId: number | undefined,
): { directCents: number; trips: TripContribution[] } | undefined {
  return useLiveQuery(async () => {
    if (personId === undefined) return { directCents: 0, trips: [] };
    const debts = await db.debts.where("personId").equals(personId).toArray();
    let directCents = 0;
    for (const debt of debts) {
      if (debt.status === "settled") continue;
      const total = await paymentsTotalFor(debt.id!);
      directCents += signedBalanceCents(debt, total);
    }
    const myTrips = await db.trips.where("participantIds").equals(ME_ID).toArray();
    const trips: TripContribution[] = [];
    for (const trip of myTrips) {
      if (!trip.participantIds.includes(personId)) continue;
      const entries = await ledgerEntriesForTrip(trip.id!);
      const netCents = pairwiseNetCents(entries, ME_ID, personId);
      if (netCents !== 0) {
        trips.push({ tripId: trip.id!, tripName: trip.name, netCents });
      }
    }
    return { directCents, trips };
  }, [personId]);
}

export interface OverallSummary {
  netCents: number;
  owedToMeCents: number;
  iOweCents: number;
}

/** Whole-portfolio summary across every open debt plus my trip exposure. Live. */
export function useOverallSummary(): OverallSummary | undefined {
  return useLiveQuery(async () => {
    const debts = await db.debts.where("status").equals("open").toArray();
    let owedToMe = 0;
    let iOwe = 0;
    for (const debt of debts) {
      const total = await paymentsTotalFor(debt.id!);
      const signed = signedBalanceCents(debt, total);
      if (signed >= 0) owedToMe += signed;
      else iOwe += -signed;
    }
    const tripsNet = await myTripsNetCents();
    if (tripsNet >= 0) owedToMe += tripsNet;
    else iOwe += -tripsNet;
    return { netCents: owedToMe - iOwe, owedToMeCents: owedToMe, iOweCents: iOwe };
  });
}

/** Payments total for a debt, live (used on the debt detail screen). */
export function usePaymentsTotal(debtId: number | undefined): number | undefined {
  return useLiveQuery(
    () => (debtId === undefined ? 0 : paymentsTotalFor(debtId)),
    [debtId],
  );
}
