// Working out whether a message really came from the friend it's about.
//
// A link opens for whoever taps it, so an answer to Gabe's offer can come from
// anyone in the group chat. Phones are told apart by the uid on what they send.
// The first time we hear from someone there's only the name to go on.

import type { Person } from "../db/models";
import type { Sender } from "./messages";

export const firstName = (name: string) => name.trim().split(/\s+/)[0];

export const sameFirstName = (a: string, b: string) =>
  firstName(a).toLowerCase() === firstName(b).toLowerCase();

/** False means ask: it's a stranger, or this friend on a phone they haven't
 *  used with us before. Going by the name is only right for a phone nobody else
 *  here is known by, which features/identity.ts#comesFrom checks too. */
export function isFrom(person: Pick<Person, "name" | "remoteUid">, from: Sender): boolean {
  return person.remoteUid === undefined
    ? sameFirstName(person.name, from.name)
    : person.remoteUid === from.uid;
}
