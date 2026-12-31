import { describe, expect, it } from "vitest";
import { ME_ID, type Trip, type TripExpense, type TripSettlement } from "../src/db/models";
import { buildThread, dayLabel, memberMath, standing, unreadIn } from "../src/lib/thread";
import { participantNetCents, expenseLedgerEntries, settlementLedgerEntry } from "../src/lib/tripSplit";

const day = (d: number, hour = 0) => new Date(2026, 5, d, hour).getTime();
const SAM = 1;
const GABE = 2;

const expense = (id: number, date: number, more: Partial<TripExpense> = {}): TripExpense => ({
  id,
  tripId: 1,
  description: "Uber",
  totalCents: 3000,
  paidByParticipantId: ME_ID,
  date,
  splitMode: "equal",
  splits: [ME_ID, SAM, GABE].map((participantId) => ({ participantId, amountCents: 1000 })),
  createdAt: date + id,
  ...more,
});
const paid = (id: number, date: number, more: Partial<TripSettlement> = {}): TripSettlement => ({
  id,
  tripId: 1,
  fromParticipantId: SAM,
  toParticipantId: ME_ID,
  amountCents: 1000,
  date,
  createdAt: date + id,
  ...more,
});
const members = [
  { mid: "m-me", participantId: ME_ID, name: "Cayl" },
  { mid: "m-sam", participantId: SAM, name: "Sam" },
  { mid: "m-gabe", participantId: GABE, name: "Gabe" },
];

describe("a group's thread", () => {
  it("puts the newest day first and the newest thing first in it", () => {
    const days = buildThread(
      { members: [members[0], { ...members[1], joinedAt: day(2, 9) }, members[2]] },
      // The hotel was written down last but happened first.
      [expense(1, day(2)), expense(3, day(2)), expense(9, day(1))],
      [paid(4, day(3))],
    );
    expect(days.map((d) => d.items.map((i) => i.key))).toEqual([["p4"], ["jm-sam", "e3", "e1"], ["e9"]]);
  });

  it("doesn't announce me to myself", () => {
    expect(buildThread({ members: [{ ...members[0], joinedAt: day(1) }] }, [], [])).toEqual([]);
  });

  it("names days the way people do", () => {
    const now = day(10, 15);
    expect(dayLabel(day(10), now)).toBe("Today");
    expect(dayLabel(day(9), now)).toBe("Yesterday");
    expect(dayLabel(day(3), now)).toBe("Wed, Jun 3");
    expect(dayLabel(new Date(2025, 11, 31).getTime(), now)).toBe("Wed, Dec 31, 2025");
    // The clocks go forward that night, so it's a 23-hour day.
    expect(dayLabel(new Date(2026, 2, 8).getTime(), new Date(2026, 2, 9, 1).getTime())).toBe("Yesterday");
  });

  it("counts what others did since I looked, and nothing of mine", () => {
    const trip: Pick<Trip, "members" | "seenAt"> = { members, seenAt: 500 };
    const rows = [
      { by: "m-sam", sentAt: 400 },
      { by: "m-sam", sentAt: 600 },
      { by: "m-me", sentAt: 700 },
      { by: "m-gabe" },
    ];
    expect(unreadIn(trip, rows)).toBe(1);
    expect(unreadIn({ members }, rows)).toBe(2);
    // Only ever on this phone.
    expect(unreadIn({}, [{}, {}])).toBe(0);
  });

  it("explains a balance with three numbers that add up to it", () => {
    const expenses = [expense(1, day(1)), expense(2, day(2), { paidByParticipantId: SAM, totalCents: 3000 })];
    const payments = [paid(3, day(3), { fromParticipantId: GABE, amountCents: 700 })];
    const entries = [
      ...expenses.flatMap((e) => expenseLedgerEntries(e.paidByParticipantId, e.splits)),
      ...payments.map(settlementLedgerEntry),
    ];
    for (const who of [ME_ID, SAM, GABE]) {
      const { spentCents, partCents, settledCents } = memberMath(who, expenses, payments);
      expect(spentCents - partCents + settledCents).toBe(participantNetCents(entries, who));
    }
  });
});

describe("where everyone stands", () => {
  const mine = { room: "trip-1", host: "m-me", members };
  const theirs = { room: "trip-1|_owner", host: "m-sam", members };

  it("says what each person still needs in a group I started", () => {
    expect(standing({ members }, SAM, true)).toBeUndefined();
    expect(standing(mine, ME_ID, false)).toBe("in");
    expect(standing(mine, SAM, false)).toBe("connect");
    expect(standing(mine, SAM, true)).toBe("sending");
    const with_ = (more: object) => ({ ...mine, members: [members[0], { ...members[1], ...more }] });
    expect(standing(with_({ invitedAt: 1 }), SAM, true)).toBe("waiting");
    expect(standing(with_({ invitedAt: 1, joinedAt: 2 }), SAM, true)).toBe("in");
    // Disconnecting doesn't take anyone out of a group.
    expect(standing(with_({ joinedAt: 2 }), SAM, false)).toBe("in");
    expect(standing(with_({ joinedAt: 2, left: true }), SAM, true)).toBe("left");
  });

  it("leaves inviting to whoever started it", () => {
    expect(standing(theirs, SAM, false)).toBe("in");
    expect(standing(theirs, GABE, false)).toBe("waiting");
  });
});
