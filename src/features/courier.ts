// Carries my moves to connected friends, and to the trips we share. "Shake on
// it" is the whole gesture: a few seconds later, long enough to think better of
// it, it's in their inbox.
//
// Only things I did, and only after a tap of mine: it works through what's
// `untold` or in `db.tripOut` and never makes anything up. What it can't deliver
// stays there, so the screen says so, and it tries again when the app comes back
// into view.

import { liveQuery } from "dexie";
import { useSyncExternalStore } from "react";
import { db, getSettings } from "../db/db";
import { feel } from "../lib/feel";
import { firstName } from "../lib/who";
import { mySender } from "./identity";
import { isConnected, sendTo } from "./mail";
import { sendOut, undoOut } from "./trips/out";
import { roomIsGone } from "./trips/shared";
import { findUntold, movedAt, told, undoFor, untoldKey, untoldMessage, type Untold } from "./untold";

export const UNDO_MS = 5000;
const SENT_MS = 2200;

/** One move, on its way to one friend or one group. */
interface Parcel {
  key: string;
  to: string;
  /** When I did it. */
  at: number;
  /** Housekeeping, like the list of who's in a group. Goes at once, and there's
   *  nothing to say about it. */
  quiet?: boolean;
  /** Throws when it didn't get there. */
  send(): Promise<void>;
  undo?: () => Promise<void>;
}

export interface Outgoing {
  /** Going in a moment, and still mine to take back. */
  waiting: Parcel[];
  sending: boolean;
  /** Who just got something: first names, and names of groups. */
  sentTo: string[];
  /** Moves that couldn't be delivered, by key. */
  failed: ReadonlySet<string>;
}

let state: Outgoing = { waiting: [], sending: false, sentTo: [], failed: new Set() };
const listeners = new Set<() => void>();
function set(patch: Partial<Outgoing>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function useOutgoing(): Outgoing {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/** Whether a move will find its own way there, so nothing has to be asked.
 *  Older than the connection doesn't count: I may have thought better of it. */
export const goesByItself = (item: Untold): boolean =>
  isConnected(item.person) && movedAt(item) >= (item.person.connectedAt ?? 0);

/** True from doing it until it's there, unless it didn't go through. */
export function useOnItsWay(item: Untold | undefined): boolean {
  const { failed } = useOutgoing();
  return item !== undefined && goesByItself(item) && !failed.has(untoldKey(item));
}

let timer: ReturnType<typeof setTimeout> | undefined;
let clearSent: ReturnType<typeof setTimeout> | undefined;
/** What's on its way right now. Too late to take back. */
let going: string[] = [];

async function findParcels(): Promise<Parcel[]> {
  const parcels = (await findUntold()).filter(goesByItself).map(
    (item): Parcel => ({
      key: untoldKey(item),
      to: firstName(item.person.name),
      at: movedAt(item),
      undo: undoFor(item),
      send: async () => {
        const me = mySender(await getSettings());
        const message = me && untoldMessage(item, me);
        if (!message) return;
        await sendTo(item.person, message);
        await told(item);
      },
    }),
  );
  for (const item of await db.tripOut.toArray()) {
    const trip = await db.trips.get(item.tripId);
    if (!trip?.room) continue;
    const quiet = item.kind === "roster" || item.kind === "hi";
    parcels.push({
      key: item.key,
      to: trip.name,
      at: quiet ? 0 : item.at,
      quiet,
      undo: undoOut(item),
      send: async () => {
        if (!(await sendOut(trip, item))) await roomIsGone(trip.id!);
      },
    });
  }
  return parcels;
}

function plan(parcels: Parcel[]): void {
  const waiting = parcels.filter(({ key }) => !state.failed.has(key) && !going.includes(key));
  set({ waiting });
  clearTimeout(timer);
  if (waiting.length === 0 || going.length > 0) return;
  // Together, once the last of them has had its moment: posting a receipt puts
  // several people's shares on the tab at once.
  const last = Math.max(...waiting.map((p) => p.at));
  timer = setTimeout(() => void deliver(), Math.min(UNDO_MS, Math.max(0, last + UNDO_MS - Date.now())));
}

const replan = async () => plan(await findParcels());

async function deliver(): Promise<void> {
  if (going.length > 0 || state.waiting.length === 0) return;
  clearTimeout(timer);
  going = state.waiting.map((p) => p.key);
  set({ waiting: [], sending: state.waiting.some((p) => !p.quiet) });
  const sentTo: string[] = [];
  const failed = new Set(state.failed);
  const now = new Map((await findParcels()).map((p) => [p.key, p]));
  for (const key of going) {
    // Gone means it was taken back at the last moment.
    const parcel = now.get(key);
    if (!parcel) continue;
    try {
      await parcel.send();
      if (!parcel.quiet && !sentTo.includes(parcel.to)) sentTo.push(parcel.to);
    } catch (err) {
      console.error(err);
      failed.add(key);
    }
  }
  going = [];
  set({ sending: false, sentTo, failed });
  if (sentTo.length > 0 && document.visibilityState === "visible") feel("send");
  clearTimeout(clearSent);
  clearSent = setTimeout(() => set({ sentTo: [] }), SENT_MS);
  await replan();
}

/** Give whatever didn't go through another chance. */
export function retry(): void {
  set({ failed: new Set() });
  void replan();
}

export function startCourier(): void {
  liveQuery(findParcels).subscribe({ next: plan, error: (err) => console.error(err) });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") retry();
    // Leaving the app is as good as letting go of it.
    else if (state.waiting.length > 0) void deliver();
  });
  window.addEventListener("online", retry);
}
