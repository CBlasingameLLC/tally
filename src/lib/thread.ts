// A group's expenses and payments as one conversation: the newest day on top,
// the newest thing in it first. Pure, so the order is tested.

import {
  ME_ID,
  type Trip,
  type TripExpense,
  type TripMember,
  type TripSettlement,
} from "../db/models";
import { startOfDay } from "./reminders";
import { isShared, memberFor, ownerOf } from "./room";

export type ThreadItem = { key: string; at: number } & (
  | { kind: "expense"; expense: TripExpense }
  | { kind: "paid"; payment: TripSettlement }
  | { kind: "joined"; member: TripMember }
);

export interface ThreadDay {
  day: number;
  items: ThreadItem[];
}

export function buildThread(
  trip: Pick<Trip, "members">,
  expenses: TripExpense[],
  payments: TripSettlement[],
): ThreadDay[] {
  const days = new Map<number, ThreadItem[]>();
  const put = (date: number, item: ThreadItem) => {
    const day = startOfDay(date);
    days.set(day, [...(days.get(day) ?? []), item]);
  };
  for (const expense of expenses) {
    put(expense.date, { kind: "expense", key: `e${expense.id}`, at: expense.createdAt, expense });
  }
  for (const payment of payments) {
    put(payment.date, { kind: "paid", key: `p${payment.id}`, at: payment.createdAt, payment });
  }
  for (const member of trip.members ?? []) {
    if (member.joinedAt === undefined || member.participantId === ME_ID) continue;
    put(member.joinedAt, { kind: "joined", key: `j${member.mid}`, at: member.joinedAt, member });
  }
  return [...days]
    .sort(([a], [b]) => b - a)
    .map(([day, items]) => ({ day, items: items.sort((a, b) => b.at - a.at) }));
}

export function dayLabel(day: number, now: number = Date.now()): string {
  const today = startOfDay(now);
  if (day === today) return "Today";
  // Noon, so a day that's an hour short or long still lands on the one before.
  if (day === startOfDay(today - 43_200_000)) return "Yesterday";
  const sameYear = new Date(day).getFullYear() === new Date(now).getFullYear();
  return new Date(day).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** What the others have done since I last looked. */
export function unreadIn(
  trip: Pick<Trip, "members" | "seenAt">,
  rows: Pick<TripExpense | TripSettlement, "by" | "sentAt">[],
): number {
  const me = memberFor(trip, ME_ID)?.mid;
  return rows.filter((r) => r.by !== me && (r.sentAt ?? 0) > (trip.seenAt ?? 0)).length;
}

/** What someone has put in, what they've used, and what's been paid back. The
 *  three add up to their balance, so anyone can check the math. */
export function memberMath(
  participantId: number,
  expenses: TripExpense[],
  payments: TripSettlement[],
): { spentCents: number; partCents: number; settledCents: number } {
  let spentCents = 0;
  let partCents = 0;
  let settledCents = 0;
  for (const e of expenses) {
    if (e.paidByParticipantId === participantId) spentCents += e.totalCents;
    partCents += e.splits.find((s) => s.participantId === participantId)?.amountCents ?? 0;
  }
  for (const p of payments) {
    if (p.fromParticipantId === participantId) settledCents += p.amountCents;
    if (p.toParticipantId === participantId) settledCents -= p.amountCents;
  }
  return { spentCents, partCents, settledCents };
}

/** Where somebody stands with a shared group.
 *  `connect`: they need to connect with me before they can be let in.
 *  `sending`: we're connected, and their invite hasn't gone out yet.
 *  `waiting`: they have an invite, or somebody else is seeing to it. */
export type Standing = "in" | "connect" | "sending" | "waiting" | "left";

export function standing(
  trip: Pick<Trip, "room" | "host" | "members">,
  participantId: number,
  connected: boolean,
): Standing | undefined {
  const member = memberFor(trip, participantId);
  if (!isShared(trip) || !member) return undefined;
  if (member.left) return "left";
  if (participantId === ME_ID || member.mid === trip.host || member.joinedAt !== undefined) {
    return "in";
  }
  if (ownerOf(trip.room) || member.invitedAt !== undefined) return "waiting";
  return connected ? "sending" : "connect";
}
