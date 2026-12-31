// Group expense splitting math for Trips. No I/O, no Dexie — every function
// here is a deterministic function of its inputs so it can be unit-tested
// exhaustively, mirroring the convention in finance.ts and reminders.ts.
//
// A trip's ledger is built from two kinds of directed edges:
//   - each TripExpense.splits entry: a participant owes the payer their share
//   - each TripSettlement: a literal transfer from one participant to another
// Both reduce to the same shape, `LedgerEntry`, so netting logic is shared.

import type { TripExpenseSplit } from "../db/models";

export interface LedgerEntry {
  /** Who owes (or paid, for a settlement). */
  fromParticipantId: number;
  /** Who is owed (or received the settlement). */
  toParticipantId: number;
  amountCents: number;
}

/**
 * Divide `totalCents` into `count` integer shares that sum to exactly
 * `totalCents`. Remainder cents (from integer division) go one-at-a-time to
 * the first shares — the same "absorb the remainder" convention used for the
 * final installment in finance.ts#amortizationSchedule.
 */
function distributeCents(totalCents: number, count: number): number[] {
  if (count === 0) return [];
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < remainder ? 1 : 0));
}

/** Split `totalCents` evenly across `participantIds` (remainder-safe). */
export function equalSplit(
  totalCents: number,
  participantIds: number[],
): TripExpenseSplit[] {
  return distributeCents(totalCents, participantIds.length).map((amountCents, i) => ({
    participantId: participantIds[i],
    amountCents,
  }));
}

/**
 * Divide `totalCents` proportionally by `weights` (same length/order),
 * using the largest-remainder method: each share is floored, then leftover
 * cents go one-at-a-time to whichever shares had the largest fractional
 * remainder, so the result always sums to exactly `totalCents` without
 * favoring earlier entries the way `distributeCents` does.
 */
function proportionalDistribute(totalCents: number, weights: number[]): number[] {
  const weightSum = weights.reduce((s, w) => s + w, 0);
  if (weightSum === 0 || totalCents === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (w / weightSum) * totalCents);
  const floors = raw.map(Math.floor);
  const remainder = totalCents - floors.reduce((s, x) => s + x, 0);
  const byLargestFraction = raw
    .map((r, i) => ({ i, frac: r - floors[i] }))
    .sort((a, b) => b.frac - a.frac);
  const result = [...floors];
  for (let k = 0; k < remainder; k++) {
    result[byLargestFraction[k % byLargestFraction.length].i] += 1;
  }
  return result;
}

/** Turn one expense's splits into ledger edges: each non-payer share is an
 *  implicit debt to the payer. A payer's own share (if included) cancels
 *  itself out and contributes no edge. */
export function expenseLedgerEntries(
  paidByParticipantId: number,
  splits: TripExpenseSplit[],
): LedgerEntry[] {
  return splits
    .filter(
      (s) => s.participantId !== paidByParticipantId && s.amountCents !== 0,
    )
    .map((s) => ({
      fromParticipantId: s.participantId,
      toParticipantId: paidByParticipantId,
      amountCents: s.amountCents,
    }));
}

/** Amount owed TO `a` BY `b`, across all ledger entries (positive = b owes
 *  a, negative = a owes b). Consistent with participantNetCents: summing
 *  pairwiseNetCents(entries, a, x) over every other participant x equals
 *  participantNetCents(entries, a). */
export function pairwiseNetCents(
  entries: LedgerEntry[],
  a: number,
  b: number,
): number {
  let net = 0;
  for (const e of entries) {
    if (e.fromParticipantId === b && e.toParticipantId === a) net += e.amountCents;
    else if (e.fromParticipantId === a && e.toParticipantId === b) net -= e.amountCents;
  }
  return net;
}

/**
 * Convert a settlement (a real cash payment) into a ledger entry. Expense
 * edges mean "from owes to"; a settlement of "fromParticipantId paid
 * toParticipantId" cancels that much of an existing "fromParticipantId owes
 * toParticipantId" debt, which — under the same summed-edges convention — is
 * the *reverse* edge: `{from: toParticipantId, to: fromParticipantId}`.
 */
export function settlementLedgerEntry(settlement: {
  fromParticipantId: number;
  toParticipantId: number;
  amountCents: number;
}): LedgerEntry {
  return {
    fromParticipantId: settlement.toParticipantId,
    toParticipantId: settlement.fromParticipantId,
    amountCents: settlement.amountCents,
  };
}

/** This participant's net position across all ledger entries (+ = owed to them). */
export function participantNetCents(
  entries: LedgerEntry[],
  participantId: number,
): number {
  let net = 0;
  for (const e of entries) {
    if (e.toParticipantId === participantId) net += e.amountCents;
    else if (e.fromParticipantId === participantId) net -= e.amountCents;
  }
  return net;
}

export interface ParticipantNet {
  participantId: number;
  netCents: number;
}

export interface SuggestedSettlement {
  fromParticipantId: number;
  toParticipantId: number;
  amountCents: number;
}

/**
 * Minimum-transaction settle-up suggestion: repeatedly match the largest
 * debtor with the largest creditor until everyone nets to zero. This is a
 * display simplification on top of the raw per-expense debts — it never
 * replaces them as the source of truth.
 *
 * `nameOf` decides ties. In a shared group, ids differ from phone to phone, so
 * it has to be something that doesn't (lib/room.ts#settleUp).
 */
export function simplifyDebts(
  nets: ParticipantNet[],
  nameOf: (participantId: number) => string = (id) => String(id).padStart(12, "0"),
): SuggestedSettlement[] {
  const biggestFirst = (
    a: { participantId: number; cents: number },
    b: { participantId: number; cents: number },
  ) => b.cents - a.cents || (nameOf(a.participantId) < nameOf(b.participantId) ? -1 : 1);
  const debtors = nets
    .filter((n) => n.netCents < 0)
    .map((n) => ({ participantId: n.participantId, cents: -n.netCents }))
    .sort(biggestFirst);
  const creditors = nets
    .filter((n) => n.netCents > 0)
    .map((n) => ({ participantId: n.participantId, cents: n.netCents }))
    .sort(biggestFirst);

  const settlements: SuggestedSettlement[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const amount = Math.min(debtor.cents, creditor.cents);
    if (amount > 0) {
      settlements.push({
        fromParticipantId: debtor.participantId,
        toParticipantId: creditor.participantId,
        amountCents: amount,
      });
    }
    debtor.cents -= amount;
    creditor.cents -= amount;
    if (debtor.cents === 0) i++;
    if (creditor.cents === 0) j++;
  }
  return settlements;
}

export interface ReceiptItemAssignment {
  amountCents: number;
  /** Who shares this item — usually one person, can be more for a shared
   *  item like an appetizer or a bottle of wine. */
  participantIds: number[];
}

/**
 * Turn an itemized receipt into final per-person shares: each item's cost
 * splits evenly among whoever it's assigned to (remainder-safe), then tax and
 * tip (less any discount) are prorated across participants by their share of
 * the item subtotal — someone with no items owes no tax/tip. Used by the "Itemized"
 * split mode on a trip expense; `equalSplit`/custom splits are unaffected.
 */
export function splitItemizedReceipt(
  items: ReceiptItemAssignment[],
  taxCents: number,
  tipCents: number,
  discountCents = 0,
): TripExpenseSplit[] {
  const subtotals = new Map<number, number>();
  for (const item of items) {
    if (item.participantIds.length === 0) continue;
    const shares = distributeCents(item.amountCents, item.participantIds.length);
    item.participantIds.forEach((participantId, i) => {
      subtotals.set(participantId, (subtotals.get(participantId) ?? 0) + shares[i]);
    });
  }

  const extra = taxCents + tipCents - discountCents;
  if (extra !== 0 && subtotals.size > 0) {
    const participantIds = [...subtotals.keys()];
    const shares = proportionalDistribute(
      extra,
      participantIds.map((id) => subtotals.get(id)!),
    );
    participantIds.forEach((id, i) => {
      subtotals.set(id, subtotals.get(id)! + shares[i]);
    });
  }

  return [...subtotals.entries()]
    .filter(([, amountCents]) => amountCents !== 0)
    .map(([participantId, amountCents]) => ({ participantId, amountCents }));
}
