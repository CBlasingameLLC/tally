// Runs in a zone with daylight saving: CI is UTC, where these bugs can't show.
process.env.TZ = "America/Chicago";

import { describe, expect, it } from "vitest";
import { nextOccurrence, notificationTime } from "../src/lib/reminders";
import { calendarDayMs } from "../src/lib/debtMath";

const day = (y: number, m: number, d: number, h = 0) => new Date(y, m, d, h).getTime();

describe("across a daylight-saving change (Nov 1, 2026)", () => {
  it("weekly reminders stay on the same weekday at midnight", () => {
    expect(new Date(2026, 9, 28).getTimezoneOffset()).not.toBe(
      new Date(2026, 10, 4).getTimezoneOffset(),
    );
    expect(nextOccurrence(day(2026, 9, 28), "weekly")).toBe(day(2026, 10, 4));
  });

  it("calendar days stay exactly 24 hours apart for interest", () => {
    expect(calendarDayMs(day(2026, 10, 2)) - calendarDayMs(day(2026, 9, 31))).toBe(
      2 * 86_400_000,
    );
  });
});

describe("month-end reminders", () => {
  it("return to the 31st after February", () => {
    const feb = nextOccurrence(day(2027, 0, 31), "monthly", 31)!;
    expect(feb).toBe(day(2027, 1, 28));
    expect(nextOccurrence(feb, "monthly", 31)).toBe(day(2027, 2, 31));
  });
});

describe("notificationTime", () => {
  const due = day(2026, 6, 14);
  it("is 9am, then 6pm, then not at all", () => {
    expect(notificationTime(due, day(2026, 6, 10))).toBe(day(2026, 6, 14, 9));
    expect(notificationTime(due, day(2026, 6, 14, 12))).toBe(day(2026, 6, 14, 18));
    expect(notificationTime(due, day(2026, 6, 14, 20))).toBeNull();
  });
});
