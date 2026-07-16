import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import type { Debt } from "../db/models";
import {
  balanceHistory,
  lifetimeTotals,
  type BalancePoint,
  type DebtWithPayments,
  type LifetimeTotals,
} from "../lib/stats";

export interface Stats {
  totals: LifetimeTotals;
  history: BalancePoint[];
}

const EMPTY_TOTALS: LifetimeTotals = {
  lentCents: 0,
  borrowedCents: 0,
  repaidCents: 0,
  forgivenCents: 0,
};

async function statsFor(debts: Debt[]): Promise<Stats> {
  const entries: DebtWithPayments[] = [];
  const paymentsTotalByDebtId = new Map<number, number>();

  for (const debt of debts) {
    const payments = await db.payments.where("debtId").equals(debt.id!).toArray();
    paymentsTotalByDebtId.set(
      debt.id!,
      payments.reduce((s, p) => s + p.amountCents, 0),
    );
    entries.push({
      debt,
      payments: payments.map((p) => ({ date: p.date, amountCents: p.amountCents })),
    });
  }

  return {
    totals: lifetimeTotals(debts, paymentsTotalByDebtId),
    history: balanceHistory(entries),
  };
}

/** Lifetime totals + balance history for one person's debts. Live. */
export function usePersonStats(personId: number | undefined): Stats | undefined {
  return useLiveQuery(async () => {
    if (personId === undefined) return { totals: EMPTY_TOTALS, history: [] };
    const debts = await db.debts.where("personId").equals(personId).toArray();
    return statsFor(debts);
  }, [personId]);
}

/** Lifetime totals + balance history across every debt, portfolio-wide. Live. */
export function useOverallStats(): Stats | undefined {
  return useLiveQuery(() => db.debts.toArray().then(statsFor));
}
