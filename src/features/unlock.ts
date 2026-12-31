// Whether this phone has The Full Shake, the one-time purchase. Apple keeps the
// record: the iPhone app asks StoreKit every time it opens (native.ts), and what
// it answered last is remembered only so the right colors show from the start.
//
// Nothing here is a lock worth picking. It's one check in one place, and the app
// has no server to ask.

import { useSyncExternalStore } from "react";
import { isNativePlatform } from "../lib/platform";

export interface Unlock {
  owned: boolean;
  /** In the person's own currency, from the App Store. Missing until it answers. */
  price?: string;
}

const REMEMBERED = "full-shake";

let current: Unlock = {
  owned: isNativePlatform() && localStorage.getItem(REMEMBERED) === "yes",
};
const watching = new Set<() => void>();

export function setUnlock(change: Partial<Unlock>): void {
  current = { ...current, ...change };
  if (current.owned) localStorage.setItem(REMEMBERED, "yes");
  else localStorage.removeItem(REMEMBERED);
  watching.forEach((tell) => tell());
}

export function unlocked(): boolean {
  return current.owned;
}

export function watchUnlock(tell: () => void): () => void {
  watching.add(tell);
  return () => watching.delete(tell);
}

export function useUnlock(): Unlock {
  return useSyncExternalStore(watchUnlock, () => current);
}
