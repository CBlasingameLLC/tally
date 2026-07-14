import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Person } from "../../db/models";

export function usePeople(): Person[] | undefined {
  return useLiveQuery(() => db.people.orderBy("name").toArray());
}

export function usePerson(id: number | undefined): Person | undefined {
  return useLiveQuery(
    () => (id === undefined ? undefined : db.people.get(id)),
    [id],
  );
}

export async function addPerson(name: string, note?: string): Promise<number> {
  return db.people.add({
    name: name.trim(),
    note: note?.trim() || undefined,
    createdAt: Date.now(),
  });
}

export async function updatePerson(
  id: number,
  patch: Partial<Person>,
): Promise<void> {
  await db.people.update(id, patch);
}

/** Delete a person and everything attached to them. */
export async function deletePerson(id: number): Promise<void> {
  await db.transaction(
    "rw",
    db.people,
    db.debts,
    db.payments,
    db.reminders,
    async () => {
      const debts = await db.debts.where("personId").equals(id).toArray();
      const debtIds = debts.map((d) => d.id!).filter(Boolean);
      if (debtIds.length > 0) {
        await db.payments.where("debtId").anyOf(debtIds).delete();
        await db.reminders.where("debtId").anyOf(debtIds).delete();
      }
      await db.debts.where("personId").equals(id).delete();
      await db.people.delete(id);
    },
  );
}
