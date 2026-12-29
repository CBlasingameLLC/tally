import { db, getSettings, updateSettings } from "../db/db";
import type { Person } from "../db/models";
import type { Sender } from "../lib/messages";
import { newUid } from "../lib/uid";

/** Who I am in the links I send. Created the first time I share something. */
export async function saveMyName(name: string): Promise<Sender> {
  const settings = await getSettings();
  const me = {
    uid: settings.myUid ?? newUid(),
    name: name.trim().slice(0, 60),
  };
  await updateSettings({ myUid: me.uid, myName: me.name });
  return me;
}

/** The person a link came from, if they've sent one before. */
export async function findSender(from: Sender): Promise<Person | undefined> {
  return db.people.where("remoteUid").equals(from.uid).first();
}

/** Remember that a sender is this person, so their next link needs no asking. */
export async function linkSender(personId: number, from: Sender): Promise<void> {
  await db.transaction("rw", db.people, async () => {
    // Someone with a new phone gets a new uid; the old match no longer applies.
    await db.people.where("remoteUid").equals(from.uid).modify({ remoteUid: undefined });
    await db.people.update(personId, { remoteUid: from.uid });
  });
}
