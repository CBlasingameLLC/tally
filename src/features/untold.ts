// Things I've done that the other person can't know about yet: I closed the
// sheet without sending them, or they're about to go (features/courier.ts).

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import type { Deal, Debt, Payment, Person } from "../db/models";
import { outgoingDealMessage } from "../lib/deal";
import type { Sender, ShareMessage } from "../lib/messages";
import { firstName } from "../lib/who";
import { canUndoDeal, dealTold, deleteDeal, undoDeal } from "./deals/api";
import { closeDebt } from "./debts/api";
import { deletePayment } from "./payments/api";
import { closeMessage, paymentMessage } from "./payments/shared";

export type Untold = { person: Person } & (
  | { kind: "deal"; deal: Deal; canUndo: boolean }
  | { kind: "payment"; debt: Debt; payment: Payment }
  | { kind: "close"; debt: Debt }
);

/** No index on `untold`: these tables are small, and it's almost always empty. */
export async function findUntold(): Promise<Untold[]> {
  const found: Untold[] = [];
  const personOf = (id: number) => db.people.get(id);
  for (const deal of await db.deals.filter((d) => d.untold === true).toArray()) {
    const person = await personOf(deal.personId);
    if (person) found.push({ kind: "deal", person, deal, canUndo: await canUndoDeal(deal) });
  }
  for (const payment of await db.payments.filter((p) => p.untold === true).toArray()) {
    const debt = await db.debts.get(payment.debtId);
    const person = debt && (await personOf(debt.personId));
    if (person) found.push({ kind: "payment", person, debt, payment });
  }
  for (const debt of await db.debts.filter((d) => d.untold === true).toArray()) {
    const person = await personOf(debt.personId);
    if (person) found.push({ kind: "close", person, debt });
  }
  return found;
}

export function useUntold(): Untold[] | undefined {
  return useLiveQuery(findUntold);
}

/** When I did it. */
export function movedAt(item: Untold): number {
  if (item.kind === "deal") return item.deal.updatedAt;
  if (item.kind === "payment") return item.payment.createdAt;
  return item.debt.forgivenAt ?? item.debt.settledAt ?? 0;
}

/** Names one move, so a later one about the same thing is never mistaken for it. */
export function untoldKey(item: Untold): string {
  const { id } = item.kind === "deal" ? item.deal : item.kind === "payment" ? item.payment : item.debt;
  return `${item.kind}-${id}-${movedAt(item)}`;
}

/** The message that tells them. */
export function untoldMessage(item: Untold, me: Sender): ShareMessage | null {
  if (item.kind === "deal") return outgoingDealMessage(item.deal, me, firstName(item.person.name));
  if (item.kind === "close") return closeMessage(item.debt, me);
  const { debt, payment } = item;
  return paymentMessage(debt, payment, me, debt.direction === "iOwe" ? "sent" : "received");
}

export async function told(item: Untold): Promise<void> {
  if (item.kind === "deal") await dealTold(item.deal.id!);
  else if (item.kind === "payment") await paymentTold(item.payment.id!);
  else await closeTold(item.debt.id!);
}

/** Take it back while nobody's heard. Absent when that would lose something. */
export function undoFor(item: Untold): (() => Promise<void>) | undefined {
  if (item.kind === "close") return () => closeDebt(item.debt.id!, "open");
  if (item.kind === "payment") {
    // Money they told me about is theirs to take back, not mine.
    return item.debt.direction === "iOwe" ? () => deletePayment(item.payment.id!) : undefined;
  }
  const { deal, canUndo } = item;
  if (canUndo) return () => undoDeal(deal.id!);
  return deal.status === "theirMove" && deal.rounds.length === 1
    ? () => deleteDeal(deal.id!)
    : undefined;
}

/** Word is on its way about a payment, or about a debt I closed. */
export async function paymentTold(id: number): Promise<void> {
  await db.payments.update(id, { untold: undefined });
}
export async function closeTold(debtId: number): Promise<void> {
  await db.debts.update(debtId, { untold: undefined });
}
