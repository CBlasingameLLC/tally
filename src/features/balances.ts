import { useLiveQuery } from "dexie-react-hooks";
import { db, peekSettings } from "../db/db";
import { ME_ID, type Debt } from "../db/models";
import { signedBalanceCents } from "../lib/debtMath";
import { settleUp } from "../lib/room";
import { ledgerEntriesForTrip, tripNets } from "./trips/api";
import { participantNetCents } from "../lib/tripSplit";

/** A debt's signed live balance, with its payments loaded. */
async function signedBalanceOf(debt: Debt): Promise<number> {
  const payments = await db.payments.where("debtId").equals(debt.id!).toArray();
  return signedBalanceCents(debt, payments);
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

/** My position with one person in every trip we share, nonzero entries only.
 *  Each trip keeps its own currency — it's fixed when the trip is created and
 *  doesn't follow later changes to the app's default. */
async function sharedTripContributions(personId: number): Promise<TripContribution[]> {
  const myTrips = await db.trips.where("participantIds").equals(ME_ID).toArray();
  const contributions: TripContribution[] = [];
  for (const trip of myTrips) {
    if (!trip.participantIds.includes(personId)) continue;
    // Who paid for what doesn't matter here, only who pays whom to get even. If
    // the group says I'm square, nobody's tab may say otherwise.
    let netCents = 0;
    for (const s of settleUp(trip, await tripNets(trip))) {
      if (s.fromParticipantId === personId && s.toParticipantId === ME_ID) netCents += s.amountCents;
      if (s.fromParticipantId === ME_ID && s.toParticipantId === personId) netCents -= s.amountCents;
    }
    if (netCents === 0) continue;
    contributions.push({
      tripId: trip.id!,
      tripName: trip.name,
      currency: trip.currency,
      netCents,
    });
  }
  return contributions;
}

/** Open 1:1 debts with one person, summed per currency (+ = they owe me). */
async function directNets(personId: number): Promise<Map<string, number>> {
  const debts = await db.debts.where("personId").equals(personId).toArray();
  const byCurrency = new Map<string, number>();
  for (const debt of debts) {
    if (debt.status !== "open") continue;
    addToMap(byCurrency, debt.currency, await signedBalanceOf(debt));
  }
  return byCurrency;
}

/** Net position with one person, one entry per currency (+ = they owe me):
 *  direct 1:1 debts plus our shared-trip nets. */
export async function personNets(personId: number): Promise<CurrencyNet[]> {
  const settings = await peekSettings();
  const byCurrency = await directNets(personId);
  for (const trip of await sharedTripContributions(personId)) {
    addToMap(byCurrency, trip.currency, trip.netCents);
  }
  return toSortedNets(byCurrency, settings.defaultCurrency);
}

/** Live version of `personNets`. */
export function usePersonNetCents(
  personId: number | undefined,
): CurrencyNet[] | undefined {
  return useLiveQuery(
    async () => (personId === undefined ? [] : personNets(personId)),
    [personId],
  );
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
    return {
      direct: toSortedNets(await directNets(personId), settings.defaultCurrency),
      trips: await sharedTripContributions(personId),
    };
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
 *  appears, even at zero, so the summary card always has something to show). */
export async function overallSummary(): Promise<CurrencySummary[]> {
  const { defaultCurrency } = await peekSettings();
  const owedByCurrency = new Map<string, number>();
  const oweByCurrency = new Map<string, number>();
  function add(currency: string, signedCents: number) {
    if (signedCents >= 0) addToMap(owedByCurrency, currency, signedCents);
    else addToMap(oweByCurrency, currency, -signedCents);
  }

  for (const debt of await db.debts.where("status").equals("open").toArray()) {
    add(debt.currency, await signedBalanceOf(debt));
  }

  // Trips I'm not a participant in never contribute — that's the point of
  // ME_ID being optional. Netted per currency before splitting into owed/owe.
  const tripNets = new Map<string, number>();
  for (const trip of await db.trips.where("participantIds").equals(ME_ID).toArray()) {
    const entries = await ledgerEntriesForTrip(trip.id!);
    addToMap(tripNets, trip.currency, participantNetCents(entries, ME_ID));
  }
  for (const [currency, netCents] of tripNets) {
    if (netCents !== 0) add(currency, netCents);
  }

  const currencies = new Set([
    defaultCurrency,
    ...owedByCurrency.keys(),
    ...oweByCurrency.keys(),
  ]);
  return [...currencies]
    .map((currency) => {
      const owedToMeCents = owedByCurrency.get(currency) ?? 0;
      const iOweCents = oweByCurrency.get(currency) ?? 0;
      return { currency, owedToMeCents, iOweCents, netCents: owedToMeCents - iOweCents };
    })
    .sort((a, b) =>
      a.currency === defaultCurrency
        ? -1
        : b.currency === defaultCurrency
          ? 1
          : a.currency.localeCompare(b.currency),
    );
}

/** Live version of `overallSummary`. */
export function useOverallSummary(): CurrencySummary[] | undefined {
  return useLiveQuery(overallSummary);
}
