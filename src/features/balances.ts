import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import type { Debt } from "../db/models";
import { accruedInterestCents, debtBalanceCents } from "../lib/finance";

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

/** Net position with one person, in cents (+ = they owe me). Live. */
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
    return net;
  }, [personId]);
}

export interface OverallSummary {
  netCents: number;
  owedToMeCents: number;
  iOweCents: number;
}

/** Whole-portfolio summary across every open debt. Live. */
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
