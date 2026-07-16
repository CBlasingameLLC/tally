import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Payment } from "../../db/models";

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

export async function addPayment(
  debtId: number,
  amountCents: number,
  date: number,
  note?: string,
): Promise<number> {
  return db.payments.add({
    debtId,
    amountCents,
    date,
    note: note?.trim() || undefined,
    createdAt: Date.now(),
  });
}

export async function deletePayment(id: number): Promise<void> {
  await db.payments.delete(id);
}
