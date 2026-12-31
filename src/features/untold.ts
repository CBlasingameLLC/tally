// Things I've done that the other person can't know about yet, because I closed
// the sheet without sending them.

import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";
import type { Deal, Debt, Payment, Person } from "../db/models";
import { canUndoDeal } from "./deals/api";

export type Untold = { person: Person } & (
  | { kind: "deal"; deal: Deal; canUndo: boolean }
  | { kind: "payment"; debt: Debt; payment: Payment }
  | { kind: "close"; debt: Debt }
);

/** No index on `untold`: these tables are small, and it's almost always empty. */
async function findUntold(): Promise<Untold[]> {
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

/** Word is on its way about a payment, or about a debt I closed. */
export async function paymentTold(id: number): Promise<void> {
  await db.payments.update(id, { untold: undefined });
}
export async function closeTold(debtId: number): Promise<void> {
  await db.debts.update(debtId, { untold: undefined });
}
