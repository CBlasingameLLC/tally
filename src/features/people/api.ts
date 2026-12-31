import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Person } from "../../db/models";
import { deleteDebts } from "../debts/api";
import { closeInboxes } from "../mail";
import { isShared } from "../../lib/room";
import { removeFromDraftSplits } from "../splits/api";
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
 *  part of a group's expenses or settlements, or a posted receipt — removing
 *  them would leave everyone else's share pointing at nobody. */
export async function deletePerson(id: number): Promise<void> {
  const trips = await db.trips.where("participantIds").equals(id).toArray();
  const blocking: string[] = [];
  for (const trip of trips) {
    if (isShared(trip)) throw new Error(`You're both in "${trip.name}". Take them out of it, or leave it, first.`);
    if (await hasTripActivity(trip.id!, id)) blocking.push(`"${trip.name}"`);
  }
  const posted = await db.splits
    .where("status")
    .equals("posted")
    .filter((s) => s.participantIds.includes(id))
    .toArray();
  for (const split of posted) blocking.push(`"${split.title}"`);
  if (blocking.length > 0) {
    throw new Error(
      `They're part of the math in ${blocking.join(", ")}. Delete that first.`,
    );
  }

  await deleteDebts(await db.debts.where("personId").equals(id).primaryKeys());
  for (const trip of trips) await removeTripParticipant(trip.id!, id);
  await db.deals.where("personId").equals(id).delete();
  await db.favors.where("personId").equals(id).delete();
  await db.repeats.where("personId").equals(id).delete();
  await removeFromDraftSplits(id);
  await db.mail.where("personId").equals(id).delete();
  const person = await db.people.get(id);
  await db.people.delete(id);
  // Not waited for: iCloud can be slow, and they're already gone from here.
  if (person) void closeInboxes(person);
}
