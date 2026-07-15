import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Debt } from "../../db/models";

export function useDebtsForPerson(
  personId: number | undefined,
): Debt[] | undefined {
  return useLiveQuery(
    () =>
      personId === undefined
        ? []
        : db.debts.where("personId").equals(personId).reverse().sortBy("openedAt"),
    [personId],
  );
}

export function useDebt(id: number | undefined): Debt | undefined {
  return useLiveQuery(
    () => (id === undefined ? undefined : db.debts.get(id)),
    [id],
  );
}

export type NewDebtInput = Omit<Debt, "id" | "createdAt" | "status"> &
  Partial<Pick<Debt, "status">>;

export async function addDebt(input: NewDebtInput): Promise<number> {
  return db.debts.add({
    ...input,
    status: input.status ?? "open",
    createdAt: Date.now(),
  });
}

export async function updateDebt(
  id: number,
  patch: Partial<Debt>,
): Promise<void> {
  await db.debts.update(id, patch);
}

export async function setDebtStatus(
  id: number,
  status: Debt["status"],
): Promise<void> {
  if (status === "forgiven") {
    // Nothing left to remind about, and the balance freezes as of now.
    await db.transaction("rw", db.debts, db.reminders, async () => {
      await db.debts.update(id, { status, forgivenAt: Date.now() });
      await db.reminders.where("debtId").equals(id).delete();
    });
  } else {
    await db.debts.update(id, { status, forgivenAt: undefined });
  }
}

export async function deleteDebt(id: number): Promise<void> {
  await db.transaction("rw", db.debts, db.payments, db.reminders, async () => {
    await db.payments.where("debtId").equals(id).delete();
    await db.reminders.where("debtId").equals(id).delete();
    await db.debts.delete(id);
  });
}
