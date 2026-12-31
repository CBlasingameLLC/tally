// A trip we all share: what its phones say to each other, and who may say what.
//
// The trip lives in one iCloud "room". Everything anyone does in it is a letter
// left there, never changed afterwards, and every phone works out the same trip
// by reading the same letters. iCloud signs each one with the account it came
// from and stamps it with its own clock, so neither can be made up:
//
//   - Only whoever started the trip says who's in it.
//   - Anyone in it can add an expense. It counts right away: joining was the yes.
//   - Changing one, or taking it off, is for who added it, who paid for it, or
//     who started the trip.
//   - A payment counts once the person who was owed says it reached them. Until
//     they've joined there's nobody to ask, so it counts as written.
//   - Of two changes to the same thing, the later one wins. Taken off stays off.
//
// Everything here is pure. features/trips/shared.ts keeps the ledger in step.

import type { SplitMode, Trip, TripExpense, TripMember, TripSettlement } from "../db/models";
import { formatMoneyBrief } from "./format";
import {
  fail,
  optional,
  pack,
  readAmount,
  readArray,
  readCurrency,
  readDate,
  readDescription,
  readExtra,
  readNote,
  readObject,
  readOneOf,
  readText,
  readUid,
  unpack,
} from "./wire";
import { simplifyDebts, type ParticipantNet, type SuggestedSettlement } from "./tripSplit";
import { firstName } from "./who";

/** One person in the trip, as whoever started it lists them. */
export type RosterEntry = Pick<TripMember, "mid" | "name" | "account" | "phone" | "left">;

export interface ExpenseEntry {
  kind: "expense";
  uid: string;
  what: string;
  cents: number;
  paidBy: string;
  date: number;
  mode: SplitMode;
  parts: { mid: string; cents: number }[];
  items?: { what: string; cents: number; mids: string[] }[];
  taxCents?: number;
  tipCents?: number;
  discountCents?: number;
}

export interface PaidEntry {
  kind: "paid";
  uid: string;
  from: string;
  to: string;
  cents: number;
  date: number;
  note?: string;
}

export type RoomEntry =
  | ExpenseEntry
  | PaidEntry
  /** From whoever was owed: that payment reached me. */
  | { kind: "got"; uid: string }
  /** Take this expense or payment off. */
  | { kind: "gone"; uid: string }
  | { kind: "roster"; name: string; currency: string; members: RosterEntry[] }
  | { kind: "hi" }
  | { kind: "bye" };

export const MAX_MEMBERS = 50;
const MAX_ITEMS = 100;

export const encodeEntry = (entry: RoomEntry): string => pack(entry);

export function decodeEntry(encoded: string): RoomEntry | null {
  try {
    return readEntry(unpack(encoded));
  } catch {
    return null;
  }
}

/** What iCloud calls an account. */
const readAccount = (v: unknown) =>
  typeof v === "string" && /^[\w-]{1,80}$/.test(v) ? v : fail();

export function readRoster(value: unknown): RosterEntry[] {
  const members = readArray(value, MAX_MEMBERS, (v) => {
    const raw = readObject(v);
    return {
      mid: readUid(raw.mid),
      name: readText(raw.name, 60),
      account: optional(raw.account, readAccount),
      phone: optional(raw.phone, readUid),
      ...(raw.left === true && { left: true }),
    };
  });
  return new Set(members.map((m) => m.mid)).size === members.length ? members : fail();
}

function readEntry(value: unknown): RoomEntry {
  const raw = readObject(value);
  switch (raw.kind) {
    case "expense": {
      const parts = readArray(raw.parts, MAX_MEMBERS, (v) => {
        const part = readObject(v);
        return { mid: readUid(part.mid), cents: readExtra(part.cents) };
      });
      const cents = readAmount(raw.cents);
      // The shares are what everyone's balance comes from, so they have to add up.
      if (parts.reduce((sum, p) => sum + p.cents, 0) !== cents) fail();
      if (new Set(parts.map((p) => p.mid)).size !== parts.length) fail();
      return {
        kind: "expense",
        uid: readUid(raw.uid),
        what: readDescription(raw.what),
        cents,
        paidBy: readUid(raw.paidBy),
        date: readDate(raw.date),
        mode: readOneOf(raw.mode, ["equal", "custom", "itemized"] as const),
        parts,
        items: optional(raw.items, (items) =>
          readArray(items, MAX_ITEMS, (v) => {
            const item = readObject(v);
            return {
              what: readDescription(item.what),
              cents: readAmount(item.cents),
              mids: readArray(item.mids, MAX_MEMBERS, readUid),
            };
          }),
        ),
        taxCents: optional(raw.taxCents, readExtra),
        tipCents: optional(raw.tipCents, readExtra),
        discountCents: optional(raw.discountCents, readExtra),
      };
    }
    case "paid": {
      const from = readUid(raw.from);
      const to = readUid(raw.to);
      if (from === to) fail();
      return {
        kind: "paid",
        uid: readUid(raw.uid),
        from,
        to,
        cents: readAmount(raw.cents),
        date: readDate(raw.date),
        note: optional(raw.note, readNote),
      };
    }
    case "got":
    case "gone":
      return { kind: raw.kind, uid: readUid(raw.uid) };
    case "roster":
      return {
        kind: "roster",
        name: readDescription(raw.name),
        currency: readCurrency(raw.currency),
        members: readRoster(raw.members),
      };
    case "hi":
    case "bye":
      return { kind: raw.kind };
    default:
      return fail();
  }
}

// ---------- Who's who ----------

export const isShared = (trip: Pick<Trip, "room"> | undefined): boolean =>
  trip?.room !== undefined;

/** The iCloud account a room or an inbox belongs to, when it isn't mine. */
export const ownerOf = (place: string | undefined): string | undefined => place?.split("|")[1];

export const memberFor = (
  { members }: Pick<Trip, "members">,
  participantId: number,
): TripMember | undefined => members?.find((m) => m.participantId === participantId);

/** Who a letter is from, going by the iCloud account it was left with. "me" is
 *  this phone's own. Nobody means it isn't from anyone in the trip. */
export function speaker(
  trip: Pick<Trip, "members" | "room" | "host">,
  account: string,
  myMid: string | undefined,
): TripMember | undefined {
  const mid =
    account === "me"
      ? myMid
      : account === ownerOf(trip.room)
        ? trip.host
        : trip.members?.find((m) => m.account === account)?.mid;
  return trip.members?.find((m) => m.mid === mid);
}

// ---------- Who may say what ----------

type Shared = Pick<Trip, "members" | "host" | "room">;

const midOf = (trip: Shared, participantId: number) => memberFor(trip, participantId)?.mid;

/** Whether this person may change an expense, or take it off. */
export function mayChange(
  trip: Shared,
  expense: Pick<TripExpense, "by" | "paidByParticipantId">,
  mid: string | undefined,
): boolean {
  if (!isShared(trip)) return true;
  return (
    mid !== undefined &&
    (mid === expense.by || mid === trip.host || mid === midOf(trip, expense.paidByParticipantId))
  );
}

/** Whether this person may take a payment off. For whoever it was meant for,
 *  that's how to say it never came. */
export function mayRemovePayment(
  trip: Shared,
  payment: Pick<TripSettlement, "by" | "toParticipantId">,
  mid: string | undefined,
): boolean {
  if (!isShared(trip)) return true;
  return (
    mid !== undefined &&
    (mid === payment.by || mid === trip.host || mid === midOf(trip, payment.toParticipantId))
  );
}

/** Whether a payment changes anyone's balance yet. */
export function paymentCounts(
  trip: Shared,
  payment: Pick<TripSettlement, "by" | "toParticipantId" | "gotAt" | "sentAt">,
): boolean {
  // Nobody's name on it means it was only ever on this phone.
  if (payment.by === undefined || payment.gotAt !== undefined) return true;
  const to = memberFor(trip, payment.toParticipantId);
  if (!to || to.mid === payment.by) return true;
  if (to.mid !== trip.host && to.joinedAt === undefined) return true;
  // Written down before they could be asked. Both times are iCloud's, so every
  // phone comes to the same answer.
  return payment.sentAt !== undefined && payment.sentAt < (to.joinedAt ?? 0);
}

/** Who pays whom to make everyone even. The same on every phone, and what "you
 *  owe Gabe" means anywhere a group is counted. */
export const settleUp = (
  trip: Pick<Trip, "members">,
  nets: ParticipantNet[],
): SuggestedSettlement[] =>
  trip.members
    ? simplifyDebts(nets, (id) => memberFor(trip, id)?.mid ?? `~${id}`)
    : simplifyDebts(nets);

// ---------- What the others get told ----------

/** Words for an alert. `line` is for everyone; `lines` has better ones for those
 *  it's about, by `mid`. Both follow a name, which the reader's own phone fills
 *  in, so nobody can sign as someone else. */
export interface EntryWords {
  line: string;
  lines: Record<string, string>;
}

export function entryWords(
  entry: RoomEntry,
  trip: Pick<Trip, "currency" | "members">,
  by: string,
  before?: { expense: TripExpense } | { paid: TripSettlement },
): EntryWords | null {
  const money = (cents: number) => formatMoneyBrief(cents, trip.currency);
  const name = (mid: string) =>
    firstName(trip.members?.find((m) => m.mid === mid)?.name ?? "someone");
  switch (entry.kind) {
    case "expense": {
      const what = `${entry.what}: ${money(entry.cents)}`;
      const did = before ? "Changed" : "Added";
      const paid = entry.paidBy === by ? "" : `, paid by ${name(entry.paidBy)}`;
      const lines: Record<string, string> = {};
      for (const { mid, cents } of entry.parts) {
        if (cents > 0) lines[mid] = `${did} ${what}${paid}. Your part is ${money(cents)}.`;
      }
      if (entry.paidBy !== by) lines[entry.paidBy] = `${did} ${what}, paid by you.`;
      delete lines[by];
      return { line: `${did} ${what}${paid}.`, lines };
    }
    case "paid": {
      const amount = money(entry.cents);
      const lines: Record<string, string> = {};
      if (entry.from === by) {
        lines[entry.to] = `Says they paid you ${amount}. Got it?`;
        return { line: `Paid ${name(entry.to)} ${amount}.`, lines };
      }
      if (entry.to === by) {
        lines[entry.from] = `Got your ${amount}. You're good.`;
        return { line: `Got ${amount} from ${name(entry.from)}.`, lines };
      }
      lines[entry.from] = `Put down that you paid ${name(entry.to)} ${amount}.`;
      lines[entry.to] = `Put down that ${name(entry.from)} paid you ${amount}. Got it?`;
      return { line: `Put down that ${name(entry.from)} paid ${name(entry.to)} ${amount}.`, lines };
    }
    case "got": {
      if (!before || !("paid" in before)) return null;
      const { amountCents, fromParticipantId } = before.paid;
      const from = trip.members?.find((m) => m.participantId === fromParticipantId);
      if (!from) return null;
      return {
        line: `Got ${money(amountCents)} from ${firstName(from.name)}.`,
        lines: { [from.mid]: `Got your ${money(amountCents)}. You're good.` },
      };
    }
    case "gone": {
      if (!before) return null;
      const lines: Record<string, string> = {};
      if ("expense" in before) {
        const { description, splits, paidByParticipantId } = before.expense;
        const line = `Took off ${description}.`;
        for (const m of trip.members ?? []) {
          const inOnIt =
            m.participantId === paidByParticipantId ||
            splits.some((s) => s.participantId === m.participantId && s.amountCents > 0);
          if (inOnIt && m.mid !== by) lines[m.mid] = line;
        }
        return { line, lines };
      }
      const { amountCents, fromParticipantId, toParticipantId } = before.paid;
      const from = trip.members?.find((m) => m.participantId === fromParticipantId);
      const to = trip.members?.find((m) => m.participantId === toParticipantId);
      if (!from || !to) return null;
      if (to.mid === by) {
        lines[from.mid] = `Hasn't seen your ${money(amountCents)} yet. Check that it went through.`;
        return { line: `Hasn't seen ${money(amountCents)} from ${firstName(from.name)} yet.`, lines };
      }
      const line = `Took back a ${money(amountCents)} payment to ${firstName(to.name)}.`;
      if (from.mid !== by) lines[from.mid] = line;
      lines[to.mid] = `Took back a ${money(amountCents)} payment to you.`;
      return { line, lines };
    }
    // Quiet ones: the trip shows them, and nobody's phone buzzes.
    case "roster":
    case "hi":
    case "bye":
      return null;
  }
}
