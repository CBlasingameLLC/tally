import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Payment } from "../../db/models";
import { debtOutstandingCents } from "../../lib/debtMath";
import { setDebtStatus } from "../debts/api";
import { syncNativeReminders } from "../reminders/api";

export function usePaymentsForDebt(
  debtId: number | undefined,
): Payment[] | undefined {
  return useLiveQuery(
    () =>
      debtId === undefined
        ? []
        : db.payments.where("debtId").equals(debtId).reverse().sortBy("date"),
    [debtId],
  );
}

async function outstandingFor(debtId: number): Promise<number | undefined> {
  const debt = await db.debts.get(debtId);
  if (!debt) return undefined;
  const payments = await db.payments.where("debtId").equals(debtId).toArray();
  return debtOutstandingCents(debt, payments);
}

/** Settle an open debt that's now paid exactly in full; otherwise just refresh
 *  its reminders with the new amount. */
async function afterPaymentChange(debtId: number): Promise<void> {
  const debt = await db.debts.get(debtId);
  if (debt?.status === "open" && (await outstandingFor(debtId)) === 0) {
    await setDebtStatus(debtId, "settled");
  } else {
    await syncNativeReminders(debtId);
  }
}

/** Record a payment. Paying a debt off exactly settles it, so it stops
 *  accruing interest and drops out of the live balances on its own. Pass
 *  `pending` for one the other person still has to confirm. */
export async function addPayment(
  debtId: number,
  amountCents: number,
  date: number,
  note?: string,
  shared: { uid?: string; pending?: boolean; untold?: boolean } = {},
): Promise<number> {
  const id = await db.payments.add({
    debtId,
    amountCents,
    date,
    note: note?.trim() || undefined,
    uid: shared.uid,
    status: shared.pending ? "pending" : undefined,
    untold: shared.untold,
    createdAt: Date.now(),
  });
  await afterPaymentChange(debtId);
  return id;
}

/** Count a pending payment: the other person has it. */
export async function confirmPayment(id: number): Promise<void> {
  const payment = await db.payments.get(id);
  if (!payment?.status) return;
  await db.payments.update(id, { status: undefined, untold: undefined });
  await afterPaymentChange(payment.debtId);
}

/** Delete a payment. If it's what had paid the debt off, the debt reopens; a
 *  debt settled by hand with money still owed stays settled. */
export async function deletePayment(id: number): Promise<void> {
  const payment = await db.payments.get(id);
  if (!payment) return;
  const { debtId } = payment;
  const before = await outstandingFor(debtId);
  await db.payments.delete(id);
  const after = await outstandingFor(debtId);
  const debt = await db.debts.get(debtId);
  const wasPaidOff = before !== undefined && before <= 0;
  if (debt?.status === "settled" && wasPaidOff && after !== undefined && after > 0) {
    await setDebtStatus(debtId, "open");
  } else {
    await syncNativeReminders(debtId);
  }
}
