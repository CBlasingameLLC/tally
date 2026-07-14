import { describe, expect, it } from "vitest";
import {
  DAY_MS,
  daysUntilDue,
  describeDue,
  nextOccurrence,
  normalizeRecurrence,
  reminderStatus,
} from "../src/lib/reminders";

// A fixed "now" with a time-of-day component, so we also prove the status/day
// math is based on the calendar day, not the raw millisecond delta.
const NOW = new Date(2026, 6, 14, 10, 30, 0).getTime(); // Jul 14 2026, 10:30
const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime();

describe("daysUntilDue", () => {
  it("counts whole calendar days regardless of time of day", () => {
    expect(daysUntilDue(day(2026, 6, 14), NOW)).toBe(0);
    expect(daysUntilDue(day(2026, 6, 15), NOW)).toBe(1);
    expect(daysUntilDue(day(2026, 6, 13), NOW)).toBe(-1);
    expect(daysUntilDue(day(2026, 6, 24), NOW)).toBe(10);
  });
});

describe("reminderStatus", () => {
  it("classifies overdue / due today / upcoming by calendar day", () => {
    expect(reminderStatus(day(2026, 6, 13), NOW)).toBe("overdue");
    expect(reminderStatus(day(2026, 6, 14), NOW)).toBe("dueToday");
    expect(reminderStatus(day(2026, 6, 15), NOW)).toBe("upcoming");
  });

  it("treats earlier-today as still due today, not overdue", () => {
    const earlierToday = new Date(2026, 6, 14, 1, 0, 0).getTime();
    expect(reminderStatus(earlierToday, NOW)).toBe("dueToday");
  });
});

describe("describeDue", () => {
  it("reads naturally around today", () => {
    expect(describeDue(day(2026, 6, 14), NOW)).toBe("Due today");
    expect(describeDue(day(2026, 6, 15), NOW)).toBe("Due tomorrow");
    expect(describeDue(day(2026, 6, 19), NOW)).toBe("Due in 5 days");
    expect(describeDue(day(2026, 6, 13), NOW)).toBe("Overdue by 1 day");
    expect(describeDue(day(2026, 6, 11), NOW)).toBe("Overdue by 3 days");
  });
});

describe("nextOccurrence", () => {
  it("advances weekly by exactly seven days", () => {
    expect(nextOccurrence(day(2026, 6, 14), "weekly")).toBe(
      day(2026, 6, 14) + 7 * DAY_MS,
    );
  });

  it("advances monthly and clamps to the last day of a short month", () => {
    expect(nextOccurrence(day(2026, 0, 15), "monthly")).toBe(day(2026, 1, 15));
    // Jan 31 -> Feb 28 (2026 is not a leap year), not Mar 3.
    expect(nextOccurrence(day(2026, 0, 31), "monthly")).toBe(day(2026, 1, 28));
  });

  it("advances yearly and returns null for one-offs", () => {
    expect(nextOccurrence(day(2026, 6, 14), "yearly")).toBe(day(2027, 6, 14));
    expect(nextOccurrence(day(2026, 6, 14), "none")).toBeNull();
  });
});

describe("normalizeRecurrence", () => {
  it("passes known values through and defaults everything else to none", () => {
    expect(normalizeRecurrence("weekly")).toBe("weekly");
    expect(normalizeRecurrence("monthly")).toBe("monthly");
    expect(normalizeRecurrence("yearly")).toBe("yearly");
    expect(normalizeRecurrence(undefined)).toBe("none");
    expect(normalizeRecurrence("nonsense")).toBe("none");
  });
});
