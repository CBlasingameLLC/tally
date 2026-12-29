// Debt-level balance math, shared by the live balances (features/balances.ts)
// and the lifetime stats (lib/stats.ts). Pure — no I/O, no Dexie.

import type { Debt, Payment } from "../db/models";
import {
  accruedInterestCents,
  debtBalanceCents,
  type DatedPayment,
} from "./finance";

export type PaymentLike = Pick<Payment, "date" | "amountCents" | "status">;

/** Payments that count toward the balance: not the ones still waiting for the
 *  other person to confirm they arrived. */
export function confirmedPayments<T extends PaymentLike>(payments: T[]): T[] {
  return payments.filter((p) => p.status === undefined);
}

/**
 * Collapse a timestamp to its local calendar day, expressed as UTC midnight so
 * consecutive days are always exactly 24h apart (DST can't add or lose an
 * hour). Interest is charged per calendar day: payment dates only carry
 * day-level precision, so mixing them with to-the-millisecond "now" values
 * would leave a stray few cents owed (or overpaid) after paying in full.
 */
export function calendarDayMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/** The moment a debt's balance should be measured at: when it was closed
 *  (settled or forgiven debts are frozen), otherwise now. */
export function debtAsOf(debt: Debt, now: number = Date.now()): number {
  if (debt.status === "forgiven") return debt.forgivenAt ?? now;
  if (debt.status === "settled") return debt.settledAt ?? now;
  return now;
}

/** Total confirmed payments. */
export function paymentsTotalCents(payments: PaymentLike[]): number {
  return confirmedPayments(payments).reduce((sum, p) => sum + p.amountCents, 0);
}

/** Interest accrued on a debt so far, net of the effect of its payments. */
export function debtInterestCents(
  debt: Debt,
  payments: PaymentLike[],
  asOf: number = debtAsOf(debt),
): number {
  const dated: DatedPayment[] = confirmedPayments(payments).map((p) => ({
    date: calendarDayMs(p.date),
    amountCents: p.amountCents,
  }));
  return accruedInterestCents(
    debt.principalCents,
    {
      type: debt.interestType,
      annualRate: debt.interestRate,
      compoundPeriodsPerYear: debt.compoundPeriodsPerYear,
    },
    calendarDayMs(debt.openedAt),
    calendarDayMs(asOf),
    dated,
  );
}

/**
 * Outstanding balance of a single debt: principal + accrued interest −
 * payments, in cents. Always the gross amount (direction is applied by the
 * caller when netting). Negative means overpaid.
 */
export function debtOutstandingCents(
  debt: Debt,
  payments: PaymentLike[],
  asOf: number = debtAsOf(debt),
): number {
  return debtBalanceCents(
    debt.principalCents,
    debtInterestCents(debt, payments, asOf),
    paymentsTotalCents(payments),
  );
}

/** Signed contribution of a debt to a net position (+ = they owe me). */
export function signedBalanceCents(debt: Debt, payments: PaymentLike[], asOf?: number): number {
  const outstanding = debtOutstandingCents(debt, payments, asOf);
  return debt.direction === "owedToMe" ? outstanding : -outstanding;
}
