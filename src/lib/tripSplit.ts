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
 * Split `totalCents` evenly across `participantIds`. Remainder cents (from
 * integer division) go one-at-a-time to the first participants in the list,
 * so the shares always sum to exactly `totalCents` — the same "absorb the
 * remainder" convention used for the final installment in
 * finance.ts#amortizationSchedule.
 */
export function equalSplit(
  totalCents: number,
  participantIds: number[],
): TripExpenseSplit[] {
  const n = participantIds.length;
  if (n === 0) return [];
  const base = Math.floor(totalCents / n);
  const remainder = totalCents - base * n;
  return participantIds.map((participantId, i) => ({
    participantId,
    amountCents: base + (i < remainder ? 1 : 0),
  }));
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
 */
export function simplifyDebts(nets: ParticipantNet[]): SuggestedSettlement[] {
  const debtors = nets
    .filter((n) => n.netCents < 0)
    .map((n) => ({ participantId: n.participantId, cents: -n.netCents }))
    .sort((a, b) => b.cents - a.cents);
  const creditors = nets
    .filter((n) => n.netCents > 0)
    .map((n) => ({ participantId: n.participantId, cents: n.netCents }))
    .sort((a, b) => b.cents - a.cents);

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
