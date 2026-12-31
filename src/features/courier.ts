// Carries my moves to connected friends. "Shake on it" is the whole gesture:
// a few seconds later, long enough to think better of it, it's in their inbox.
//
// Only things I did, and only after a tap of mine: it works through what's
// `untold` and never makes anything up. What it can't deliver stays untold, so
// Home says so, and it tries again when the app comes back into view.

import { liveQuery } from "dexie";
import { useSyncExternalStore } from "react";
import { getSettings } from "../db/db";
import { feel } from "../lib/feel";
import { firstName } from "../lib/who";
import { mySender } from "./identity";
import { isConnected, sendTo } from "./mail";
import { findUntold, movedAt, told, untoldKey, untoldMessage, type Untold } from "./untold";

export const UNDO_MS = 5000;
const SENT_MS = 2200;

export interface Outgoing {
  /** Going in a moment, and still mine to take back. */
  waiting: Untold[];
  sending: boolean;
  /** First names of who just got something. */
  sentTo: string[];
  /** Moves that couldn't be delivered, by `untoldKey`. */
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

function plan(items: Untold[]): void {
  const waiting = items.filter((i) => {
    const key = untoldKey(i);
    return goesByItself(i) && !state.failed.has(key) && !going.includes(key);
  });
  set({ waiting });
  clearTimeout(timer);
  if (waiting.length === 0 || going.length > 0) return;
  // Together, once the last of them has had its moment: posting a receipt puts
  // several people's shares on the tab at once.
  const last = Math.max(...waiting.map(movedAt));
  timer = setTimeout(() => void deliver(), Math.min(UNDO_MS, Math.max(0, last + UNDO_MS - Date.now())));
}

const replan = async () => plan(await findUntold());

async function deliver(): Promise<void> {
  if (going.length > 0 || state.waiting.length === 0) return;
  clearTimeout(timer);
  going = state.waiting.map(untoldKey);
  set({ waiting: [], sending: true });
  const sentTo: string[] = [];
  const failed = new Set(state.failed);
  const me = mySender(await getSettings());
  const now = new Map((await findUntold()).map((i) => [untoldKey(i), i]));
  for (const key of going) {
    // Gone means it was taken back at the last moment.
    const item = now.get(key);
    const message = item && me && untoldMessage(item, me);
    if (!message) continue;
    try {
      await sendTo(item.person, message);
      await told(item);
      const name = firstName(item.person.name);
      if (!sentTo.includes(name)) sentTo.push(name);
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
  liveQuery(findUntold).subscribe({ next: plan, error: (err) => console.error(err) });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") retry();
    // Leaving the app is as good as letting go of it.
    else if (state.waiting.length > 0) void deliver();
  });
  window.addEventListener("online", retry);
}
