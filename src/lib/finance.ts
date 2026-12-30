// Pure finance math. No I/O, no dependencies — every function here is a
// deterministic function of its inputs so it can be unit-tested exhaustively.
//
// CONVENTIONS
//   * Money is always integer cents.
//   * Rates are annual decimals (0.05 === 5% per year).
//   * Timestamps are epoch milliseconds.
//   * A "not a lender / not financial advice" disclaimer is shown in the UI
//     wherever these numbers are surfaced.

import type { InterestType } from "../db/models";

const MS_PER_DAY = 86_400_000;
const DAYS_PER_YEAR = 365;

export interface InterestConfig {
  type: InterestType;
  annualRate?: number;
  compoundPeriodsPerYear?: number;
}

/** Fractional days between two instants, never negative. */
export function daysBetween(startMs: number, endMs: number): number {
  return Math.max(0, (endMs - startMs) / MS_PER_DAY);
}

/** A repayment, as far as interest math cares: when it landed and how much. */
export interface DatedPayment {
  date: number;
  amountCents: number;
}

/**
 * Total interest accrued between `startMs` and `asOfMs`, in cents, given the
 * payments made along the way. Interest only ever accrues on what is still
 * owed: each payment covers interest accrued so far first, then principal, so
 * paying early lowers every later day's interest and a repaid loan stops
 * growing.
 *
 *   - simple:   interest accrues on remaining principal only
 *   - compound: interest accrues on the whole remaining balance
 *
 * Payments dated outside the window are clamped into it, so a recorded payment
 * always counts. Returns 0 for "none" or a zero/absent rate. Rounded once, at
 * the end, to the nearest cent.
 */
export function accruedInterestCents(
  principalCents: number,
  config: InterestConfig,
  startMs: number,
  asOfMs: number,
  payments: DatedPayment[] = [],
): number {
  if (!config || config.type === "none" || !config.annualRate) return 0;
  if (asOfMs <= startMs) return 0;

  const rate = config.annualRate;
  const compound = config.type === "compound";
  const n =
    config.compoundPeriodsPerYear && config.compoundPeriodsPerYear > 0
      ? config.compoundPeriodsPerYear
      : 12;

  // For compound loans unpaid interest is folded into `principal` as it accrues.
  let principal = principalCents;
  let unpaidInterest = 0;
  let total = 0;
  let cursor = startMs;

  function accrueTo(ms: number) {
    const years = daysBetween(cursor, ms) / DAYS_PER_YEAR;
    cursor = ms;
    if (years <= 0 || principal <= 0) return;
    if (compound) {
      const interest = principal * (Math.pow(1 + rate / n, n * years) - 1);
      total += interest;
      principal += interest;
    } else {
      const interest = principal * rate * years;
      total += interest;
      unpaidInterest += interest;
    }
  }

  const ordered = payments
    .map((p) => ({
      date: Math.min(Math.max(p.date, startMs), asOfMs),
      amountCents: p.amountCents,
    }))
    .sort((a, b) => a.date - b.date);

  for (const p of ordered) {
    accrueTo(p.date);
    const toInterest = Math.min(unpaidInterest, p.amountCents);
    unpaidInterest -= toInterest;
    principal -= p.amountCents - toInterest;
  }
  accrueTo(asOfMs);

  return Math.round(total);
}

/** principal + accrued interest − payments, in cents. May go negative (overpaid). */
export function debtBalanceCents(
  principalCents: number,
  accruedInterestCents: number,
  paymentsTotalCents: number,
): number {
  return principalCents + accruedInterestCents - paymentsTotalCents;
}

export interface Installment {
  index: number;
  paymentCents: number;
  principalCents: number;
  interestCents: number;
  remainingCents: number;
}

/**
 * Fixed-payment amortization schedule. Given a principal, an annual rate, and a
 * number of equal payments, returns the per-installment breakdown. The final
 * installment absorbs any rounding remainder so the balance lands exactly at 0.
 */
export function amortizationSchedule(
  principalCents: number,
  annualRate: number,
  numberOfPayments: number,
  periodsPerYear = 12,
): Installment[] {
  const schedule: Installment[] = [];
  if (numberOfPayments <= 0 || principalCents <= 0) return schedule;

  const r = annualRate / periodsPerYear;
  const basePayment =
    r === 0
      ? principalCents / numberOfPayments
      : (principalCents * r) / (1 - Math.pow(1 + r, -numberOfPayments));

  let remaining = principalCents;
  for (let i = 1; i <= numberOfPayments; i++) {
    const interest = remaining * r;
    let principalPortion = basePayment - interest;
    let payment = basePayment;

    if (i === numberOfPayments) {
      // Clear whatever is left; avoids leaving a stray cent behind.
      principalPortion = remaining;
      payment = remaining + interest;
    }

    remaining -= principalPortion;
    schedule.push({
      index: i,
      paymentCents: Math.round(payment),
      principalCents: Math.round(principalPortion),
      interestCents: Math.round(interest),
      remainingCents: Math.round(Math.max(0, remaining)),
    });
  }
  return schedule;
}

/** Convenience: the fixed periodic payment for an amortized loan, in cents. */
export function monthlyPaymentCents(
  principalCents: number,
  annualRate: number,
  numberOfPayments: number,
  periodsPerYear = 12,
): number {
  const schedule = amortizationSchedule(
    principalCents,
    annualRate,
    numberOfPayments,
    periodsPerYear,
  );
  return schedule.length > 0 ? schedule[0].paymentCents : 0;
}
