import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Person } from "../../db/models";
import { deleteDebts } from "../debts/api";
import { hasTripActivity, removeTripParticipant } from "../trips/api";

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

/** Delete a person and everything attached to them. Throws if they're still
 *  part of a group's expenses or settlements — removing them would leave the
 *  other members' balances pointing at nobody. */
export async function deletePerson(id: number): Promise<void> {
  const trips = await db.trips.where("participantIds").equals(id).toArray();
  const blocking: string[] = [];
  for (const trip of trips) {
    if (await hasTripActivity(trip.id!, id)) blocking.push(`"${trip.name}"`);
  }
  if (blocking.length > 0) {
    throw new Error(
      `They're part of the math in ${blocking.join(", ")}. Delete their expenses there (or the whole group) first.`,
    );
  }

  await deleteDebts(await db.debts.where("personId").equals(id).primaryKeys());
  for (const trip of trips) await removeTripParticipant(trip.id!, id);
  await db.people.delete(id);
}
