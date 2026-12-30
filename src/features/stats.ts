import { useLiveQuery } from "dexie-react-hooks";
import { db, peekSettings } from "../db/db";
import type { Debt, Payment } from "../db/models";
import {
  balanceHistory,
  lifetimeTotals,
  superlatives,
  type BalancePoint,
  type DebtWithPayments,
  type LifetimeTotals,
  type Superlative,
} from "../lib/stats";

export interface Stats {
  totals: LifetimeTotals;
  history: BalancePoint[];
  currency: string;
  /** True if one or more debts were left out because they're in a different
   *  currency than `currency` — stats never blend currencies together, so
   *  foreign-currency debts are tracked on the ledger but not folded into
   *  these totals/charts. */
  hasExcludedCurrency: boolean;
}

const EMPTY_TOTALS: LifetimeTotals = {
  lentCents: 0,
  borrowedCents: 0,
  repaidCents: 0,
  forgivenCents: 0,
};

async function statsFor(allDebts: Debt[]): Promise<Stats> {
  const settings = await peekSettings();
  const currency = settings.defaultCurrency;
  const debts = allDebts.filter((d) => d.currency === currency);
  const entries: DebtWithPayments[] = [];
  const paymentsByDebtId = new Map<number, Payment[]>();

  for (const debt of debts) {
    const payments = await db.payments.where("debtId").equals(debt.id!).toArray();
    paymentsByDebtId.set(debt.id!, payments);
    entries.push({ debt, payments });
  }

  return {
    totals: lifetimeTotals(debts, paymentsByDebtId),
    history: balanceHistory(entries),
    currency,
    hasExcludedCurrency: debts.length !== allDebts.length,
  };
}

/** Lifetime totals + balance history for one person's debts, in the app's
 *  default currency. Live. */
export function usePersonStats(personId: number | undefined): Stats | undefined {
  return useLiveQuery(async () => {
    if (personId === undefined) {
      const settings = await peekSettings();
      return {
        totals: EMPTY_TOTALS,
        history: [],
        currency: settings.defaultCurrency,
        hasExcludedCurrency: false,
      };
    }
    const debts = await db.debts.where("personId").equals(personId).toArray();
    return statsFor(debts);
  }, [personId]);
}

/** Lifetime totals + balance history across every debt, portfolio-wide, in
 *  the app's default currency. Live. */
export function useOverallStats(): Stats | undefined {
  return useLiveQuery(() => db.debts.toArray().then(statsFor));
}

/** The hall of fame, with names, in the app's default currency. Live. */
export function useHallOfFame(): (Superlative & { name: string; currency: string })[] | undefined {
  return useLiveQuery(async () => {
    const [{ defaultCurrency: currency }, allDebts, allDeals, people] = await Promise.all([
      peekSettings(),
      db.debts.toArray(),
      db.deals.toArray(),
      db.people.toArray(),
    ]);
    const debts = await Promise.all(
      allDebts
        .filter((d) => d.currency === currency)
        .map(async (debt) => ({
          debt,
          payments: await db.payments.where("debtId").equals(debt.id!).toArray(),
        })),
    );
    const deals = allDeals.filter((d) => d.rounds.every((r) => r.terms.currency === currency));
    const names = new Map(people.map((p) => [p.id!, p.name]));
    return superlatives({ debts, deals }, Date.now()).flatMap((fact) => {
      const name = names.get(fact.personId);
      return name ? [{ ...fact, name, currency }] : [];
    });
  });
}
