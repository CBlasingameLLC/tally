// Platform detection + capability shims.
//
// The app runs as a plain web PWA today. When it is wrapped with Capacitor (the
// store phase), a global `Capacitor` object appears on `window`. We feature-
// detect it here rather than importing @capacitor/core so the web build carries
// no native dependency. Native-only features (camera OCR, local notifications)
// check these helpers and fall back gracefully on the web.

import type { BubbleMessage } from "./messages";

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function cap(): CapacitorGlobal | undefined {
  return (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export function isNativePlatform(): boolean {
  const c = cap();
  return !!(c && typeof c.isNativePlatform === "function" && c.isNativePlatform());
}

export function getPlatform(): "ios" | "android" | "web" {
  const c = cap();
  const p = c && typeof c.getPlatform === "function" ? c.getPlatform() : "web";
  return p === "ios" || p === "android" ? p : "web";
}

/** True when the browser can raise Web Notifications (web reminder fallback). */
export function supportsWebNotifications(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

/** Current Web Notification permission, or "unsupported" where the API is absent. */
export function webNotificationPermission():
  | NotificationPermission
  | "unsupported" {
  if (!supportsWebNotifications()) return "unsupported";
  return Notification.permission;
}

/** Ask the browser for Notification permission. Resolves to the outcome. */
export async function requestWebNotificationPermission(): Promise<
  NotificationPermission | "unsupported"
> {
  if (!supportsWebNotifications()) return "unsupported";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/** Raise a Web Notification if permission is granted. No-op otherwise. */
export function showWebNotification(title: string, body: string): void {
  if (!supportsWebNotifications() || Notification.permission !== "granted") {
    return;
  }
  try {
    new Notification(title, { body });
  } catch {
    // Some browsers only allow notifications from a service-worker context;
    // the in-app due list still covers the user, so we swallow this.
  }
}

/** True when the device exposes a camera capture path we can use on the web. */
export function supportsWebCameraCapture(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === "function"
  );
}

/** Ask the browser not to evict our storage under pressure. Everything the app
 *  knows lives in IndexedDB, so losing it means losing the ledger. Granted
 *  silently (or not) by most browsers; safe to call on every launch. */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (!(await navigator.storage?.persisted?.())) {
      await navigator.storage?.persist?.();
    }
  } catch {
    // Unsupported — backups still cover the user.
  }
}

/** What kind of device a visitor to the website is holding. */
export function visitorDevice(): "iphone" | "android" | "computer" {
  const agent = navigator.userAgent;
  if (/iPhone|iPod/.test(agent)) return "iphone";
  if (/Android/.test(agent)) return "android";
  // An iPad calls itself a Mac. It can't run the app either, so it's in the
  // same boat: scan the code with your phone.
  return "computer";
}

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/** Copy text to the clipboard. Resolves to whether it worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** What the iPhone app adds. Registered by features/native.ts; never set on
 *  the web, where each has a fallback. */
export interface NativeExtras {
  shareText(text: string, url?: string): Promise<boolean>;
  /** Open Messages right here with a bubble ready to send. Resolves to whether
   *  they sent it. `to` is a phone number, if we know it. */
  sendBubble(message: BubbleMessage, to?: string): Promise<boolean>;
  shareFile(name: string, contents: string): Promise<void>;
  /** The system document camera. Resolves to nothing if they back out. */
  scanReceipt(): Promise<Blob | undefined>;
  /** The App Store, for the one thing on sale. */
  shop: {
    /** Ask again what's owned and what it costs. False if the store didn't answer. */
    refresh(): Promise<boolean>;
    /** "pending" is waiting on a parent or the bank; it can still go through. */
    buy(): Promise<"bought" | "pending" | "cancelled">;
    /** Resolves to whether there was a purchase to bring back. */
    restore(): Promise<boolean>;
  };
  /** Wear another icon on the home screen, or nothing for the usual one. */
  setIcon(name: string | undefined): Promise<void>;
  /** Keep the clock and battery readable over a header of this text color. */
  matchStatusBar(header: HTMLElement): void;
  mail: Mailbox;
  rooms: Rooms;
}

/** How connected friends reach each other without a link: every friend gets an
 *  inbox of mine that only they can write to, and gives me one of theirs. It's
 *  iCloud's (App/Mailbox.swift), so there's no server and nothing to pay for.
 *  Anything here can fail with words fit to show; features/mail.ts decides what
 *  gets sent and what coming mail may do. */
export interface Mailbox {
  /** Make an inbox for one friend. Resolves to the link that lets them in. An
   *  `invite` travels in the open, so it has to be good for one person only. */
  open(o: { inbox: string; name: string; invite: boolean }): Promise<string>;
  /** Take up a friend's link. Resolves to where to write to them. */
  join(link: string): Promise<string>;
  /** Resolves to false when their inbox isn't there anymore. `line` is what
   *  their alert says. */
  send(o: { outbox: string; code: string; line: string }): Promise<boolean>;
  /** What's waiting, oldest first, and which inboxes are gone. `name` heads the
   *  alerts from each. */
  read(
    inboxes: { inbox: string; name: string }[],
  ): Promise<{ mail: { uid: string; inbox: string; code: string }[]; gone: string[] }>;
  clear(inbox: string, uids: string[]): Promise<void>;
  /** Throw out an inbox of mine, and hand back the key to theirs. */
  close(o: { inbox?: string; outbox?: string }): Promise<void>;
  /** "off" was turned down before, so only the Settings app can change it. */
  alerts(): Promise<"on" | "off" | "unasked">;
  /** Ask to send alerts, or open Settings if they've been turned down. */
  askForAlerts(): Promise<void>;
}

/** Where a shared trip lives: a place in the iCloud of whoever started it, that
 *  everyone in the trip can write to. Joining one is `Mailbox.join`, and gives
 *  the room its owner's name, after a "|". features/trips/shared.ts decides what
 *  gets left there and what to make of what others leave. */
export interface Rooms {
  /** `name` heads its alerts, on every phone that's in it. */
  open(o: { room: string; name: string }): Promise<void>;
  /** Make a key to a room of mine, good for one person. `guest` is what to call
   *  whoever uses it. */
  letIn(room: string): Promise<{ link: string; guest: string }>;
  shutOut(o: { room: string; guest: string }): Promise<void>;
  /** Resolves to when each was left, by iCloud's clock, or null when the room is
   *  gone or I've been shut out. One that's already there isn't left twice. */
  post(room: string, letters: RoomLetter[]): Promise<Record<string, number> | null>;
  /** What's been left in each room since last time. */
  read(rooms: { room: string; name: string; since?: string }[]): Promise<RoomPage[]>;
  /** Throw out a room of mine, or leave somebody else's. */
  close(room: string): Promise<void>;
}

export interface RoomLetter {
  key: string;
  code: string;
  /** What alerts say: `line`, or something better for some (lib/room.ts). None
   *  of it means no alert. */
  line?: string;
  lines?: Record<string, string>;
}

export interface RoomPage {
  room: string;
  /** `by` is the account it was left with, or "me". */
  letters: { key: string; code: string; by: string; at: number }[];
  since?: string;
  gone?: boolean;
}

let extras: NativeExtras | null = null;

export function setNativeExtras(e: NativeExtras | null): void {
  extras = e;
}

export function nativeExtras(): NativeExtras | null {
  return extras;
}

export function canShare(): boolean {
  if (extras) return true;
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

/** Open the system share sheet with some text, or copy it where there isn't
 *  one. The user picks who it goes to and sends it themselves. A link goes
 *  separately, which is what makes Messages show its picture instead. */
export async function shareText(text: string, url?: string): Promise<ShareResult> {
  const whole = url ? `${text}\n${url}` : text;
  if (extras) {
    try {
      return (await extras.shareText(text, url)) ? "shared" : "cancelled";
    } catch {
      return (await copyText(whole)) ? "copied" : "failed";
    }
  }
  if (canShare()) {
    try {
      await navigator.share({ text, url });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
    }
  }
  return (await copyText(whole)) ? "copied" : "failed";
}
