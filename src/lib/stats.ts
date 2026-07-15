// Pure lifetime-stats and balance-history math. No I/O, no Dexie — every
// function here is a deterministic function of its inputs, mirroring the
// convention in finance.ts and tripSplit.ts.

import { accruedInterestCents, debtBalanceCents } from "./finance";
import { startOfDay } from "./reminders";
import type { Debt } from "../db/models";

/**
 * Outstanding balance of `debt` as of `asOf`, including accrued interest.
 * Mirrors features/balances.ts#debtOutstandingCents (kept as a small local
 * copy, built from the same finance.ts primitives, so this lib module never
 * has to import "upward" from the features layer).
 */
function outstandingCentsAt(
  debt: Debt,
  paymentsTotalCents: number,
  asOf: number,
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

export interface LifetimeTotals {
  lentCents: number;
  borrowedCents: number;
  repaidCents: number;
  forgivenCents: number;
}

/**
 * Lifetime activity totals across every debt regardless of current status —
 * these are activity totals, not a current balance (that's balances.ts).
 * `paymentsTotalByDebtId` supplies each debt's summed payments.
 */
export function lifetimeTotals(
  debts: Debt[],
  paymentsTotalByDebtId: Map<number, number>,
): LifetimeTotals {
  let lentCents = 0;
  let borrowedCents = 0;
  let repaidCents = 0;
  let forgivenCents = 0;

  for (const debt of debts) {
    const paid = paymentsTotalByDebtId.get(debt.id!) ?? 0;
    if (debt.direction === "owedToMe") lentCents += debt.principalCents;
    else borrowedCents += debt.principalCents;
    repaidCents += paid;
    if (debt.status === "forgiven") {
      forgivenCents += outstandingCentsAt(debt, paid, debt.forgivenAt ?? debt.openedAt);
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
  payments: { date: number; amountCents: number }[];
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
export function balanceHistory(entries: DebtWithPayments[]): BalancePoint[] {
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
