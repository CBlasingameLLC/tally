import { describe, it, expect } from "vitest";
import {
  accruedInterestCents,
  amortizationSchedule,
  daysBetween,
  debtBalanceCents,
  monthlyPaymentCents,
} from "../src/lib/finance";

const DAY = 86_400_000;
const YEAR = 365 * DAY;

describe("daysBetween", () => {
  it("counts fractional days and never goes negative", () => {
    expect(daysBetween(0, DAY)).toBe(1);
    expect(daysBetween(0, DAY / 2)).toBe(0.5);
    expect(daysBetween(DAY, 0)).toBe(0);
  });
});

describe("accruedInterestCents", () => {
  it("returns 0 when there is no interest", () => {
    expect(accruedInterestCents(100_000, { type: "none" }, 0, YEAR)).toBe(0);
    expect(
      accruedInterestCents(100_000, { type: "simple", annualRate: 0 }, 0, YEAR),
    ).toBe(0);
  });

  it("computes simple interest over one year", () => {
    // $1000 at 5%/yr for 1 year => $50.00
    expect(
      accruedInterestCents(100_000, { type: "simple", annualRate: 0.05 }, 0, YEAR),
    ).toBe(5_000);
  });

  it("prorates simple interest for partial periods", () => {
    // half a year => half the interest
    expect(
      accruedInterestCents(
        100_000,
        { type: "simple", annualRate: 0.05 },
        0,
        YEAR / 2,
      ),
    ).toBe(2_500);
  });

  it("computes monthly-compounded interest over one year", () => {
    // $1000 at 12%/yr compounded monthly => (1.01^12 - 1) * 1000 = $126.83
    expect(
      accruedInterestCents(
        100_000,
        { type: "compound", annualRate: 0.12, compoundPeriodsPerYear: 12 },
        0,
        YEAR,
      ),
    ).toBe(12_683);
  });
});

describe("debtBalanceCents", () => {
  it("is principal + interest − payments", () => {
    expect(debtBalanceCents(100_000, 5_000, 30_000)).toBe(75_000);
  });
});

describe("amortizationSchedule", () => {
  it("returns nothing for non-positive inputs", () => {
    expect(amortizationSchedule(0, 0.1, 4)).toEqual([]);
    expect(amortizationSchedule(100_000, 0.1, 0)).toEqual([]);
  });

  it("splits evenly with zero interest", () => {
    const schedule = amortizationSchedule(100_000, 0, 4);
    expect(schedule).toHaveLength(4);
    expect(schedule.every((i) => i.paymentCents === 25_000)).toBe(true);
    expect(schedule.every((i) => i.interestCents === 0)).toBe(true);
    expect(schedule[3].remainingCents).toBe(0);
  });

  it("amortizes with interest and lands exactly at zero", () => {
    // $1200 at 12%/yr over 12 monthly payments.
    const schedule = amortizationSchedule(120_000, 0.12, 12);
    expect(schedule).toHaveLength(12);
    expect(schedule[0].paymentCents).toBe(10_662);
    expect(schedule[11].remainingCents).toBe(0);
    // Interest shrinks as principal is paid down.
    expect(schedule[0].interestCents).toBeGreaterThan(schedule[11].interestCents);
  });

  it("monthlyPaymentCents matches the first installment", () => {
    expect(monthlyPaymentCents(120_000, 0.12, 12)).toBe(10_662);
  });
});
