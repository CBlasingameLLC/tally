// Pure lifetime-stats and balance-history math. No I/O, no Dexie — every
// function here is a deterministic function of its inputs, mirroring the
// convention in finance.ts and tripSplit.ts.

import {
  confirmedPayments,
  debtOutstandingCents,
  paymentsTotalCents,
  type PaymentLike,
} from "./debtMath";
import { startOfDay } from "./reminders";
import type { Deal, Debt } from "../db/models";

export interface LifetimeTotals {
  lentCents: number;
  borrowedCents: number;
  repaidCents: number;
  forgivenCents: number;
}

/**
 * Lifetime activity totals across every debt regardless of current status —
 * these are activity totals, not a current balance (that's balances.ts).
 * `paymentsByDebtId` supplies each debt's payments (dates matter — they change
 * how much interest a forgiven debt had accrued).
 */
export function lifetimeTotals(
  debts: Debt[],
  paymentsByDebtId: Map<number, PaymentLike[]>,
): LifetimeTotals {
  let lentCents = 0;
  let borrowedCents = 0;
  let repaidCents = 0;
  let forgivenCents = 0;

  for (const debt of debts) {
    const payments = paymentsByDebtId.get(debt.id!) ?? [];
    if (debt.direction === "owedToMe") lentCents += debt.principalCents;
    else borrowedCents += debt.principalCents;
    repaidCents += paymentsTotalCents(payments);
    if (debt.status === "forgiven") {
      forgivenCents += debtOutstandingCents(debt, payments, debt.forgivenAt ?? debt.openedAt);
    }
  }

  return { lentCents, borrowedCents, repaidCents, forgivenCents };
}

export interface BalancePoint {
  date: number;
  netCents: number;
}

export interface DebtWithPayments {
  debt: Debt;
  payments: PaymentLike[];
}

/**
 * Net-balance trend over time across the given debts (+ = owed to you). A
 * trend line, not a penny-precise replay — it deliberately excludes accrued
 * interest, since the live current-balance numbers elsewhere already
 * account for that. Checkpoints are every debt-open date, payment date, and
 * forgiveness date; a forgiven debt's contribution drops to zero from its
 * `forgivenAt` checkpoint onward.
 *
 * All comparisons are bucketed to the calendar day (`startOfDay`), not the
 * millisecond. Payment dates only ever carry day-level precision (the date
 * picker has no time-of-day), while `openedAt`/`forgivenAt` are full
 * timestamps — comparing them at millisecond precision can invert same-day
 * ordering (e.g. a debt opened at 5pm vs. a payment dated "today," which
 * stores as that day's midnight) and produce a misleading zigzag for events
 * that actually all happened the same day.
 */
export function balanceHistory(allEntries: DebtWithPayments[]): BalancePoint[] {
  const entries = allEntries.map(({ debt, payments }) => ({
    debt,
    payments: confirmedPayments(payments),
  }));
  const checkpoints = new Set<number>();
  for (const { debt, payments } of entries) {
    checkpoints.add(startOfDay(debt.openedAt));
    for (const p of payments) checkpoints.add(startOfDay(p.date));
    if (debt.status === "forgiven" && debt.forgivenAt !== undefined) {
      checkpoints.add(startOfDay(debt.forgivenAt));
    }
  }

  return [...checkpoints].sort((a, b) => a - b).map((date) => {
    let netCents = 0;
    for (const { debt, payments } of entries) {
      if (date < startOfDay(debt.openedAt)) continue;
      if (
        debt.status === "forgiven" &&
        debt.forgivenAt !== undefined &&
        date >= startOfDay(debt.forgivenAt)
      ) {
        continue;
      }
      const paidSoFar = payments
        .filter((p) => startOfDay(p.date) <= date)
        .reduce((s, p) => s + p.amountCents, 0);
      const remaining = Math.max(0, debt.principalCents - paidSoFar);
      netCents += debt.direction === "owedToMe" ? remaining : -remaining;
    }
    return { date, netCents };
  });
}

/** One line in the hall of fame. The words are the screen's job. */
export type Superlative =
  | { kind: "biggestTab"; personId: number; cents: number; description?: string; iOwe: boolean }
  | { kind: "fastestPayer"; personId: number; days: number }
  | { kind: "longestTab"; personId: number; days: number; description?: string }
  | { kind: "bestHaggle"; personId: number; cents: number; description?: string }
  | { kind: "softSpot"; personId: number; cents: number }
  | { kind: "regular"; personId: number; tabs: number };

const DAY_MS = 86_400_000;
/** Calendar days, rounded because a day around a clock change isn't 24 hours. */
const daysBetween = (from: number, to: number) =>
  Math.max(0, Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS));

const top = <T>(items: Iterable<T>, score: (item: T) => number): T | undefined => {
  let best: T | undefined;
  for (const item of items) if (best === undefined || score(item) > score(best)) best = item;
  return best;
};

/**
 * The hall of fame: fun facts across every tab in one currency. Each is left
 * out until there's something true to say, so a new ledger has none.
 */
export function superlatives(
  { debts, deals }: { debts: DebtWithPayments[]; deals: Deal[] },
  now: number,
): Superlative[] {
  const found: Superlative[] = [];

  const biggest = top(debts, ({ debt }) => debt.principalCents)?.debt;
  if (biggest) {
    found.push({
      kind: "biggestTab",
      personId: biggest.personId,
      cents: biggest.principalCents,
      description: biggest.description,
      iOwe: biggest.direction === "iOwe",
    });
  }

  // Money they owed me and actually paid. Settling by hand counts; being let
  // off the hook doesn't.
  const paidBack = new Map<number, number[]>();
  for (const { debt } of debts) {
    if (debt.direction !== "owedToMe" || debt.status !== "settled" || !debt.settledAt) continue;
    const days = daysBetween(debt.openedAt, debt.settledAt);
    paidBack.set(debt.personId, [...(paidBack.get(debt.personId) ?? []), days]);
  }
  const average = (days: number[]) => days.reduce((a, b) => a + b, 0) / days.length;
  const fastest = top(paidBack, ([, days]) => -average(days));
  if (fastest) {
    found.push({ kind: "fastestPayer", personId: fastest[0], days: Math.round(average(fastest[1])) });
  }

  const oldest = top(
    debts.filter(({ debt }) => debt.status === "open"),
    ({ debt }) => -debt.openedAt,
  )?.debt;
  if (oldest && daysBetween(oldest.openedAt, now) >= 1) {
    found.push({
      kind: "longestTab",
      personId: oldest.personId,
      days: daysBetween(oldest.openedAt, now),
      description: oldest.description,
    });
  }

  // How far the first ask moved my way by the time we shook on it. As the one
  // borrowing, more is better; as the one lending, less is.
  const won = (deal: Deal) => {
    const moved = deal.rounds[deal.rounds.length - 1].terms.amountCents - deal.rounds[0].terms.amountCents;
    return deal.iLend ? -moved : moved;
  };
  const haggle = top(
    deals.filter((d) => d.status === "agreed" && d.rounds.length > 1),
    won,
  );
  if (haggle && won(haggle) > 0) {
    found.push({
      kind: "bestHaggle",
      personId: haggle.personId,
      cents: won(haggle),
      description: haggle.rounds[haggle.rounds.length - 1].terms.description,
    });
  }

  const forgiven = new Map<number, number>();
  const tabs = new Map<number, number>();
  for (const { debt, payments } of debts) {
    tabs.set(debt.personId, (tabs.get(debt.personId) ?? 0) + 1);
    if (debt.status !== "forgiven") continue;
    forgiven.set(
      debt.personId,
      (forgiven.get(debt.personId) ?? 0) + debtOutstandingCents(debt, payments),
    );
  }
  const soft = top(forgiven, ([, cents]) => cents);
  if (soft && soft[1] > 0) found.push({ kind: "softSpot", personId: soft[0], cents: soft[1] });

  const regular = top(tabs, ([, count]) => count);
  if (regular && regular[1] >= 3) {
    found.push({ kind: "regular", personId: regular[0], tabs: regular[1] });
  }
  return found;
}
