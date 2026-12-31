// A pretend iPhone with the app on it. There's only one database, so using a
// phone means putting its ledger in and taking it out again afterwards.

import "fake-indexeddb/auto";
import { db, getSettings } from "../src/db/db";
import type { Person } from "../src/db/models";
import { mySender, saveMyName } from "../src/features/identity";
import { acceptInvite, collectMail, inviteMessage, makeInvite, sendTo } from "../src/features/mail";
import { addPerson } from "../src/features/people/api";
import { sendOut } from "../src/features/trips/out";
import { collectRooms, roomIsGone } from "../src/features/trips/shared";
import { findUntold, told, untoldMessage } from "../src/features/untold";
import { buildBackup, restoreBackup } from "../src/lib/export";
import { decodeMessage, encodeMessage, type FriendMessage } from "../src/lib/messages";
import { setNativeExtras, type NativeExtras } from "../src/lib/platform";
import type { Cloud } from "./cloud";

export class Phone {
  private saved = "";
  constructor(
    private cloud: Cloud,
    readonly owner: string,
  ) {}
  async setUp() {
    await db.delete();
    await db.open();
    await saveMyName(this.owner);
    this.saved = JSON.stringify(await buildBackup());
    return this;
  }
  async use<T>(work: () => Promise<T>): Promise<T> {
    const { cloud, owner } = this;
    setNativeExtras({
      mail: cloud.as(owner),
      rooms: cloud.roomsFor(owner),
    } as unknown as NativeExtras);
    await restoreBackup(this.saved);
    const result = await work();
    this.saved = JSON.stringify(await buildBackup());
    return result;
  }
  /** Open the app: whatever's come in gets taken in. */
  open() {
    return this.use(async () => {
      await collectMail();
      await collectRooms();
      return db.mail.toArray();
    });
  }
}

export const person = async (name: string): Promise<Person> =>
  (await db.people.filter((p) => p.name === name).first())!;

/** What the courier does, without the wait. */
export async function deliver() {
  const me = mySender(await getSettings())!;
  for (const item of await findUntold()) {
    await sendTo(item.person, untoldMessage(item, me)!);
    await told(item);
  }
  for (const item of await db.tripOut.toArray()) {
    const trip = (await db.trips.get(item.tripId))!;
    if (!(await sendOut(trip, item))) await roomIsGone(trip.id!);
  }
}

/** The invite, as a link would carry it. */
export async function invite(name: string): Promise<FriendMessage> {
  await makeInvite(await person(name));
  const sent = inviteMessage(await person(name), mySender(await getSettings())!);
  return decodeMessage(encodeMessage(sent)) as FriendMessage;
}

/** `a` invites `b`, who's already on their list, and `b` says yes. */
export async function connect(a: Phone, b: Phone) {
  const message = await a.use(() => invite(b.owner));
  await b.use(() => acceptInvite(message, a.owner, async () => (await person(a.owner))?.id ?? addPerson(a.owner)));
  await a.open();
  await a.use(() => db.mail.clear());
}
