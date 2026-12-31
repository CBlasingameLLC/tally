// What alerts from shared groups need to know. The program that finishes them on
// their way in (native/ios/App/Alerts) can't see the ledger, so this tells it how
// far the app has read and who's who, by my names for them.

import { db } from "../../db/db";
import { ME_ID } from "../../db/models";
import { memberFor, ownerOf } from "../../lib/room";
import { firstName } from "../../lib/who";

interface GroupBrief {
  path: string;
  room: string;
  name: string;
  me: string;
  since?: string;
  people: Record<string, string>;
}

export async function buildBrief(): Promise<{ groups: GroupBrief[] }> {
  const groups: GroupBrief[] = [];
  for (const trip of await db.trips.filter((t) => t.room !== undefined).toArray()) {
    const me = memberFor(trip, ME_ID);
    if (!me) continue;
    const people: Record<string, string> = {};
    for (const m of trip.members ?? []) {
      const account = m.mid === trip.host ? ownerOf(trip.room) : m.account;
      const person = await db.people.get(m.participantId);
      if (account && person) people[account] = firstName(person.name);
    }
    groups.push({
      path: `group/${trip.id}`,
      room: trip.room!,
      name: trip.name,
      me: me.mid,
      since: trip.cursor,
      people,
    });
  }
  return { groups };
}
