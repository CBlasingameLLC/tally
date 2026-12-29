import { describe, expect, it } from "vitest";
import { balanceHistory, lifetimeTotals } from "../src/lib/stats";
import type { Debt } from "../src/db/models";

const DAY = 86_400_000;

function makeDebt(
  overrides: Partial<Debt> & Pick<Debt, "id" | "direction" | "principalCents" | "openedAt">,
): Debt {
  return {
    personId: 1,
    currency: "USD",
    interestType: "none",
    status: "open",
    createdAt: overrides.openedAt,
    ...overrides,
  };
}

describe("lifetimeTotals", () => {
  it("sums lent/borrowed/repaid across mixed directions and statuses", () => {
    const debts: Debt[] = [
      makeDebt({ id: 1, direction: "owedToMe", principalCents: 10_000, openedAt: 0 }),
      makeDebt({ id: 2, direction: "iOwe", principalCents: 5_000, openedAt: 0 }),
      makeDebt({
        id: 3,
        direction: "owedToMe",
        principalCents: 2_000,
        openedAt: 0,
        status: "forgiven",
        forgivenAt: 10 * DAY,
      }),
    ];
    const paid = new Map([
      [1, [{ date: 0, amountCents: 3_000 }]],
      [2, [{ date: 0, amountCents: 2_000 }]],
      [3, [{ date: 0, amountCents: 500 }]],
    ]);
    expect(lifetimeTotals(debts, paid)).toEqual({
      lentCents: 12_000,
      borrowedCents: 5_000,
      repaidCents: 5_500,
      forgivenCents: 1_500, // 2000 principal - 500 paid, no interest
    });
  });

  it("includes accrued interest in the forgiven amount", () => {
    const debts: Debt[] = [
      makeDebt({
        id: 1,
        direction: "owedToMe",
        principalCents: 10_000,
        openedAt: 0,
        status: "forgiven",
        forgivenAt: 365 * DAY,
        interestType: "simple",
        interestRate: 0.1,
      }),
    ];
    const totals = lifetimeTotals(debts, new Map());
    // 10000 principal + 10000*0.10*1yr accrued - 0 paid = 11000.
    expect(totals.forgivenCents).toBe(11_000);
  });

  it("returns zeros for no debts", () => {
    expect(lifetimeTotals([], new Map())).toEqual({
      lentCents: 0,
      borrowedCents: 0,
      repaidCents: 0,
      forgivenCents: 0,
    });
  });
});

// Calendar dates (like reminders.test.ts) rather than raw millisecond day
// multiples — balanceHistory buckets to local calendar days, and epoch 0
// only happens to line up with local midnight when the test runner's TZ is
// UTC, which isn't something to rely on.
const day = (y: number, m: number, d: number, h = 0) => new Date(y, m, d, h).getTime();

describe("balanceHistory", () => {
  it("steps down after a payment and combines multiple debts", () => {
    const a = makeDebt({
      id: 1,
      direction: "owedToMe",
      principalCents: 500,
      openedAt: day(2026, 6, 14),
    });
    const b = makeDebt({
      id: 2,
      direction: "iOwe",
      principalCents: 300,
      openedAt: day(2026, 6, 16),
    });

    const points = balanceHistory([
      { debt: a, payments: [] },
      { debt: b, payments: [{ date: day(2026, 6, 20), amountCents: 100 }] },
    ]);

    expect(points).toEqual([
      { date: day(2026, 6, 14), netCents: 500 }, // only A is open
      { date: day(2026, 6, 16), netCents: 200 }, // B opens, full 300 owed
      { date: day(2026, 6, 20), netCents: 300 }, // B paid down to 200
    ]);
  });

  it("zeroes a debt's contribution from its forgiveness checkpoint onward", () => {
    const debt = makeDebt({
      id: 1,
      direction: "owedToMe",
      principalCents: 1_000,
      openedAt: day(2026, 6, 14),
      status: "forgiven",
      forgivenAt: day(2026, 6, 24),
    });

    const points = balanceHistory([
      { debt, payments: [{ date: day(2026, 6, 17), amountCents: 200 }] },
    ]);

    expect(points).toEqual([
      { date: day(2026, 6, 14), netCents: 1_000 },
      { date: day(2026, 6, 17), netCents: 800 },
      { date: day(2026, 6, 24), netCents: 0 },
    ]);
  });

  it("collapses same-day events regardless of time-of-day", () => {
    // A debt opened at 5pm, with a payment dated (date-only) that same day —
    // the payment's stored timestamp (that day's midnight) is technically
    // *before* the debt's full openedAt timestamp, which would wrongly skip
    // the debt entirely at millisecond precision. Day-level bucketing fixes it.
    const debt = makeDebt({
      id: 1,
      direction: "owedToMe",
      principalCents: 500,
      openedAt: day(2026, 6, 14, 17),
    });
    const points = balanceHistory([
      { debt, payments: [{ date: day(2026, 6, 14, 0), amountCents: 100 }] },
    ]);
    expect(points).toEqual([{ date: day(2026, 6, 14), netCents: 400 }]);
  });

  it("returns an empty series for no debts", () => {
    expect(balanceHistory([])).toEqual([]);
  });
});
