import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { DebtDirection, Favor } from "../../db/models";

/** Someone's favors both ways, the ones still owed first. */
export function useFavorsForPerson(personId: number | undefined): Favor[] | undefined {
  return useLiveQuery(async () => {
    if (personId === undefined) return [];
    const favors = await db.favors.where("personId").equals(personId).toArray();
    return favors.sort(
      (a, b) =>
        Number(a.doneAt !== undefined) - Number(b.doneAt !== undefined) ||
        b.createdAt - a.createdAt,
    );
  }, [personId]);
}

export async function addFavor(
  personId: number,
  direction: DebtDirection,
  what: string,
): Promise<number> {
  return db.favors.add({
    personId,
    direction,
    what: what.trim().slice(0, 120),
    createdAt: Date.now(),
  });
}

export async function setFavorDone(id: number, done: boolean): Promise<void> {
  await db.favors.update(id, { doneAt: done ? Date.now() : undefined });
}

export async function deleteFavor(id: number): Promise<void> {
  await db.favors.delete(id);
}
