import { useLiveQuery } from "dexie-react-hooks";
import { db, peekSettings } from "../db/db";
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

/**
 * A net (or summary) amount tagged with its own currency. Balances never
 * blend different currencies into one number — a person (or the whole
 * portfolio) with debts in more than one currency gets one entry per
 * currency here instead of a silently-summed total. Sorted so the app's
 * default currency comes first.
 */
export interface CurrencyNet {
  currency: string;
  netCents: number;
}

function addToMap(map: Map<string, number>, currency: string, cents: number) {
  map.set(currency, (map.get(currency) ?? 0) + cents);
}

function toSortedNets(map: Map<string, number>, primaryCurrency: string): CurrencyNet[] {
  const entries = [...map.entries()].filter(([, cents]) => cents !== 0);
  if (entries.length === 0) return [{ currency: primaryCurrency, netCents: 0 }];
  entries.sort(([a], [b]) =>
    a === primaryCurrency ? -1 : b === primaryCurrency ? 1 : a.localeCompare(b),
  );
  return entries.map(([currency, netCents]) => ({ currency, netCents }));
}

/** Net position with one person, one entry per currency (+ = they owe me).
 *  Includes direct 1:1 debts plus our shared-trip net (trips are always
 *  denominated in the app's default currency today, since trip currency
 *  isn't user-editable yet). Live. */
export function usePersonNetCents(
  personId: number | undefined,
): CurrencyNet[] | undefined {
  return useLiveQuery(async () => {
    if (personId === undefined) return [];
    const settings = await peekSettings();
    const debts = await db.debts.where("personId").equals(personId).toArray();
    const byCurrency = new Map<string, number>();
    for (const debt of debts) {
      if (debt.status !== "open") continue;
      const total = await paymentsTotalFor(debt.id!);
      addToMap(byCurrency, debt.currency, signedBalanceCents(debt, total));
    }
    addToMap(byCurrency, settings.defaultCurrency, await myTripsNetCentsWithPerson(personId));
    return toSortedNets(byCurrency, settings.defaultCurrency);
  }, [personId]);
}

export interface TripContribution {
  tripId: number;
  tripName: string;
  currency: string;
  netCents: number;
}

/** Breakdown of a person's balance into "Direct" (1:1 debts, one entry per
 *  currency) plus one entry per shared trip, so combined numbers stay
 *  traceable instead of silently merging. Used on PersonPage. */
export function usePersonBalanceBreakdown(
  personId: number | undefined,
): { direct: CurrencyNet[]; trips: TripContribution[] } | undefined {
  return useLiveQuery(async () => {
    if (personId === undefined) return { direct: [], trips: [] };
    const settings = await peekSettings();
    const debts = await db.debts.where("personId").equals(personId).toArray();
    const directByCurrency = new Map<string, number>();
    for (const debt of debts) {
      if (debt.status !== "open") continue;
      const total = await paymentsTotalFor(debt.id!);
      addToMap(directByCurrency, debt.currency, signedBalanceCents(debt, total));
    }
    const myTrips = await db.trips.where("participantIds").equals(ME_ID).toArray();
    const trips: TripContribution[] = [];
    for (const trip of myTrips) {
      if (!trip.participantIds.includes(personId)) continue;
      const entries = await ledgerEntriesForTrip(trip.id!);
      const netCents = pairwiseNetCents(entries, ME_ID, personId);
      if (netCents !== 0) {
        trips.push({ tripId: trip.id!, tripName: trip.name, currency: trip.currency, netCents });
      }
    }
    return { direct: toSortedNets(directByCurrency, settings.defaultCurrency), trips };
  }, [personId]);
}

export interface CurrencySummary {
  currency: string;
  netCents: number;
  owedToMeCents: number;
  iOweCents: number;
}

/** Whole-portfolio summary across every open debt plus my trip exposure, one
 *  entry per currency actually in play (the app's default currency always
 *  appears, even at zero, so the summary card always has something to show).
 *  Live. */
export function useOverallSummary(): CurrencySummary[] | undefined {
  return useLiveQuery(async () => {
    const settings = await peekSettings();
    const debts = await db.debts.where("status").equals("open").toArray();
    const owedByCurrency = new Map<string, number>();
    const oweByCurrency = new Map<string, number>();
    for (const debt of debts) {
      const total = await paymentsTotalFor(debt.id!);
      const signed = signedBalanceCents(debt, total);
      if (signed >= 0) addToMap(owedByCurrency, debt.currency, signed);
      else addToMap(oweByCurrency, debt.currency, -signed);
    }
    const tripsNet = await myTripsNetCents();
    if (tripsNet >= 0) addToMap(owedByCurrency, settings.defaultCurrency, tripsNet);
    else addToMap(oweByCurrency, settings.defaultCurrency, -tripsNet);

    const currencies = new Set([
      settings.defaultCurrency,
      ...owedByCurrency.keys(),
      ...oweByCurrency.keys(),
    ]);
    const result: CurrencySummary[] = [...currencies].map((currency) => {
      const owedToMeCents = owedByCurrency.get(currency) ?? 0;
      const iOweCents = oweByCurrency.get(currency) ?? 0;
      return { currency, owedToMeCents, iOweCents, netCents: owedToMeCents - iOweCents };
    });
    result.sort((a, b) =>
      a.currency === settings.defaultCurrency
        ? -1
        : b.currency === settings.defaultCurrency
          ? 1
          : a.currency.localeCompare(b.currency),
    );
    return result;
  });
}

/** Payments total for a debt, live (used on the debt detail screen). */
export function usePaymentsTotal(debtId: number | undefined): number | undefined {
  return useLiveQuery(
    () => (debtId === undefined ? 0 : paymentsTotalFor(debtId)),
    [debtId],
  );
}
