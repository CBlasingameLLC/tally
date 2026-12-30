import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Debt } from "../../db/models";
import { removeRemindersForDebts, syncNativeReminders } from "../reminders/api";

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
  await syncNativeReminders(id);
}

/** Change a debt's status, stamping the moment it closed so its balance
 *  freezes there. Reopening clears both stamps. */
export async function setDebtStatus(
  id: number,
  status: Debt["status"],
): Promise<void> {
  const now = Date.now();
  await db.debts.update(id, {
    status,
    forgivenAt: status === "forgiven" ? now : undefined,
    settledAt: status === "settled" ? now : undefined,
  });
  // A forgiven debt has nothing left to remind about. A settled one keeps its
  // reminders (silenced while it's closed) in case it's reopened.
  if (status === "forgiven") {
    await removeRemindersForDebts([id]);
    // Off the hook means the dishes, too.
    await db.favors
      .where("debtId")
      .equals(id)
      .modify((favor) => {
        favor.doneAt ??= now;
      });
  } else {
    await syncNativeReminders(id);
  }
}

/** Delete debts and everything hanging off them: payments, reminders (and
 *  their notifications), receipt photos, and any favor that sweetened them. */
export async function deleteDebts(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await removeRemindersForDebts(ids);
  await db.transaction("rw", [db.debts, db.payments, db.receipts, db.deals, db.favors], async () => {
    await db.payments.where("debtId").anyOf(ids).delete();
    await db.receipts.where("debtId").anyOf(ids).delete();
    await db.deals.where("debtId").anyOf(ids).delete();
    await db.favors.where("debtId").anyOf(ids).delete();
    await db.debts.bulkDelete(ids);
  });
}

export async function deleteDebt(id: number): Promise<void> {
  await deleteDebts([id]);
}
