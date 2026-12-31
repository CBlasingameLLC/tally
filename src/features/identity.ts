import { db, getSettings, updateSettings } from "../db/db";
import type { Person, Settings } from "../db/models";
import type { Sender } from "../lib/messages";
import { isNativePlatform } from "../lib/platform";
import { newUid } from "../lib/uid";
import { isFrom } from "../lib/who";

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

/** Me, as it goes on what I send. Nobody until there's a name. */
export function mySender({ myUid, myName }: Settings): Sender | undefined {
  if (!myUid || !myName) return undefined;
  return { uid: myUid, name: myName, ...(isNativePlatform() && { app: true }) };
}

/** The person a link came from, if they've sent one before. */
export async function findSender(from: Sender): Promise<Person | undefined> {
  return db.people.where("remoteUid").equals(from.uid).first();
}

/** Whether a message can be taken as coming from this friend without asking.
 *  Someone I already know as Gabe can't be Zoe by calling themselves Zoe. */
export async function comesFrom(person: Person, from: Sender): Promise<boolean> {
  if (!isFrom(person, from)) return false;
  const known = await findSender(from);
  return known === undefined || known.id === person.id;
}

/** Remember that a sender is this person, so their next link needs no asking. */
export async function linkSender(personId: number, from: Sender): Promise<void> {
  await db.transaction("rw", db.people, async () => {
    // Someone with a new phone gets a new uid; the old match no longer applies.
    await db.people.where("remoteUid").equals(from.uid).modify({ remoteUid: undefined });
    await db.people.update(personId, { remoteUid: from.uid, hasApp: from.app });
  });
}
