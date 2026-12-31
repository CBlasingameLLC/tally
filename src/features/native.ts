// Everything the iPhone app adds, plugged into the injection points the shared
// code already has. Loaded only inside the native wrapper, so the website
// carries none of it. The other side is native/ios/App/App/PhonePlugin.swift.

import { liveQuery } from "dexie";
import { db } from "../db/db";
import { APP_NAME } from "../lib/brand";
import type { ChatEvent } from "../lib/chat";
import { buildBackup, restoreBackup } from "../lib/export";
import { setFeelPlayer } from "../lib/feel";
import { setOcrProvider, type OcrTextBox } from "../lib/ocr";
import { nativeExtras, setNativeExtras, type RoomLetter, type RoomPage } from "../lib/platform";
import { setReminderScheduler } from "../lib/reminders";
import { bubbleWords, drawBubble } from "../imessage/bubble";
import { shareLine } from "../lib/shareLink";
import { buildBoard } from "./board";
import { buildSnapshot, playChatEvents } from "./chat";
import { startCourier } from "./courier";
import { collectMail, pathForAlert } from "./mail";
import { syncAllNativeReminders } from "./reminders/api";
import { buildBrief } from "./trips/brief";
import { collectRooms } from "./trips/shared";
import { setUnlock, watchUnlock } from "./unlock";

interface BubbleCall {
  url: string;
  /** PNG, base64. */
  image: string;
  caption: string;
  subcaption: string;
  summary: string;
  /** A phone number to address it to. */
  to?: string;
}

interface Mailbag {
  mail: { uid: string; inbox: string; code: string }[];
  gone: string[];
}

/** iCloud keeps text, so words for some in particular go as JSON. */
type LetterCall = Omit<RoomLetter, "lines"> & { lines?: string };

interface Rooms {
  pages: RoomPage[];
}

interface PhoneCalls {
  recognizeText(o: { image: string }): Promise<{ boxes: OcrTextBox[] }>;
  scanReceipt(): Promise<{ image?: string }>;
  scheduleReminder(o: { id: number; title: string; body: string; at: number }): Promise<void>;
  cancelReminder(o: { id: number }): Promise<void>;
  shareText(o: { text: string; url?: string }): Promise<{ completed: boolean }>;
  /** Opens Messages over the app, with the same bubble the extension makes. */
  sendBubble(o: BubbleCall): Promise<{ sent: boolean }>;
  shareFile(o: { name: string; contents: string }): Promise<void>;
  feel(o: { sound?: string; buzz?: string }): Promise<void>;
  statusBar(o: { light: boolean }): Promise<void>;
  setIcon(o: { name?: string }): Promise<void>;
  /** Whether The Full Shake is ours, and what it costs if the store answered. */
  unlockStatus(): Promise<{ owned: boolean; price?: string }>;
  buyUnlock(): Promise<{ result: "bought" | "pending" | "cancelled" }>;
  restoreUnlock(): Promise<{ owned: boolean }>;
  /** The spitshake:// link that opened the app, once. */
  openedTo(): Promise<{ path?: string }>;
  writeSnapshot(o: { json: string }): Promise<void>;
  /** Oldest first. */
  readEvents(): Promise<{ events: { file: string; json: string }[] }>;
  clearEvents(o: { files: string[] }): Promise<void>;
  // The next six are iCloud's: Mailbox in lib/platform.ts, App/Mailbox.swift.
  openInbox(o: { inbox: string; name: string; invite: boolean }): Promise<{ link: string }>;
  joinInbox(o: { link: string }): Promise<{ outbox: string }>;
  sendMail(o: { outbox: string; code: string; line: string }): Promise<{ sent: boolean }>;
  readMail(o: { inboxes: { inbox: string; name: string }[] }): Promise<Mailbag>;
  clearMail(o: { inbox: string; uids: string[] }): Promise<void>;
  closeInbox(o: { inbox?: string; outbox?: string }): Promise<void>;
  alertStatus(): Promise<{ alerts: "on" | "off" | "unasked" }>;
  askForAlerts(): Promise<void>;
  // And these are for shared groups: Rooms in lib/platform.ts, App/Rooms.swift.
  openRoom(o: { room: string; name: string }): Promise<void>;
  letIntoRoom(o: { room: string }): Promise<{ link: string; guest: string }>;
  shutOutOfRoom(o: { room: string; guest: string }): Promise<void>;
  /** Nothing `left` means there's no room anymore. */
  postToRoom(o: { room: string; letters: LetterCall[] }): Promise<{ left?: Record<string, number> }>;
  readRooms(o: { rooms: { room: string; name: string; since?: string }[] }): Promise<Rooms>;
  closeRoom(o: { room: string }): Promise<void>;
  /** Who's who, for their alerts (features/trips/brief.ts). */
  writeGroups(o: { json: string }): Promise<void>;
  /** What the widgets show (lib/board.ts). */
  writeBoard(o: { json: string }): Promise<void>;
  /** The safety copy, kept where only this app can see it. */
  saveCopy(o: { json: string }): Promise<void>;
  readCopy(): Promise<{ json?: string }>;
}

interface CapacitorBridge {
  nativePromise(plugin: string, method: string, options: object): Promise<unknown>;
}

const phone = new Proxy({} as PhoneCalls, {
  get: (_, method: string) => (options: object = {}) =>
    (globalThis as unknown as { Capacitor: CapacitorBridge }).Capacitor.nativePromise(
      "Phone",
      method,
      options,
    ),
});

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function toBlob(base64: string, type: string): Blob {
  return new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type });
}

/**
 * iOS can clear a web view's storage when a phone runs out of room, and that's
 * where the whole ledger lives. A copy kept outside it survives that.
 */
async function bringBackLostLedger(): Promise<void> {
  const { json } = await phone.readCopy();
  if (!json || (await db.people.count()) > 0) return;
  const bring = confirm(
    `${APP_NAME} is empty, but this phone has a copy of your tabs from before (everything but receipt photos). Bring it back?`,
  );
  if (bring) await restoreBackup(json);
}

function keepCopy(): void {
  let timer: ReturnType<typeof setTimeout>;
  liveQuery(() => buildBackup({ photos: false })).subscribe({
    next: (backup) => {
      clearTimeout(timer);
      // Nobody in it means nothing worth keeping over an older copy.
      if (backup.people.length === 0) return;
      timer = setTimeout(() => void phone.saveCopy({ json: JSON.stringify(backup) }), 1000);
    },
    error: (err) => console.error(err),
  });
}

/** Go where a spitshake:// link points: a widget, or a link from a friend.
 *  Anyone can make one, so it only reaches screens that do nothing until
 *  they're tapped. */
function goTo(path: string | undefined): void {
  if (path === "home") location.hash = "#/";
  else if (path?.startsWith("mail/")) {
    // An alert was tapped. What it's about may not have been taken in yet.
    location.hash = "#/";
    void pathForAlert(path.slice(5)).then((to) => {
      if (to) location.hash = `#${to}`;
    });
  } else if (
    path &&
    /^(unlock|scan|groups|deal\/new|(person|deal|debt|group)\/\d+|open\/tab[12]-[\w-]+)$/.test(path)
  ) {
    location.hash = `#/${path}`;
  }
}

declare global {
  interface Window {
    /** Called by Swift when a purchase lands from somewhere else: a parent
     *  approved it, or it was refunded. */
    onUnlock?: (owned: boolean) => void;
    /** Called by Swift when a link or an alert opens the app while it's running. */
    onOpen?: (path: string) => void;
    /** Called by Swift when something from a friend or a group lands while the
     *  app is open. */
    onMail?: () => void;
  }
}

let lastLight: boolean | undefined;

/** Take in what happened in Messages. Files are cleared only after they've been
 *  played, so nothing is lost if the app is closed partway. */
async function catchUpWithChat(): Promise<void> {
  const { events } = await phone.readEvents();
  if (events.length === 0) return;
  const parsed = events.flatMap(({ json }) => {
    try {
      return [JSON.parse(json) as ChatEvent];
    } catch {
      return [];
    }
  });
  const skipped = await playChatEvents(parsed);
  await phone.clearEvents({ files: events.map((e) => e.file) });
  if (skipped > 0) {
    alert(
      `${skipped === 1 ? "Something" : `${skipped} things`} from Messages didn't match what's in ${APP_NAME}, so ${skipped === 1 ? "it was" : "they were"} left off. Check with your friend.`,
    );
  }
}

/** One at a time: coming back to the app twice quickly shouldn't overlap. What
 *  I did in Messages goes first, since a friend's mail may be the answer to it. */
let catchingUp = Promise.resolve();
function queueCatchUp(): void {
  catchingUp = catchingUp
    .then(catchUpWithChat)
    .catch((err) => console.error(err))
    .then(collectMail)
    .then(collectRooms);
}

export function startNative(): void {
  setOcrProvider(async (image) => (await phone.recognizeText({ image: await toBase64(image) })).boxes);
  setReminderScheduler({
    schedule: async (reminder) => {
      await phone.scheduleReminder(reminder);
      return reminder.id;
    },
    cancel: (id) => phone.cancelReminder({ id }),
  });
  setFeelPlayer((sound, buzz) => void phone.feel({ sound, buzz }));
  setNativeExtras({
    shareText: async (text, url) => (await phone.shareText({ text, url })).completed,
    sendBubble: async (message, to) => {
      const { over, big, caption, subcaption, summary } = bubbleWords(message);
      const image = await drawBubble({ over, big });
      const url = shareLine(message);
      return (await phone.sendBubble({ url, image, caption, subcaption, summary, to })).sent;
    },
    shareFile: (name, contents) => phone.shareFile({ name, contents }),
    scanReceipt: async () => {
      const { image } = await phone.scanReceipt();
      return image ? toBlob(image, "image/jpeg") : undefined;
    },
    shop: {
      refresh: async () => {
        const status = await phone.unlockStatus();
        setUnlock(status);
        return status.owned || status.price !== undefined;
      },
      buy: async () => {
        const { result } = await phone.buyUnlock();
        if (result === "bought") setUnlock({ owned: true });
        return result;
      },
      restore: async () => {
        const { owned } = await phone.restoreUnlock();
        setUnlock({ owned });
        return owned;
      },
    },
    setIcon: (name) => phone.setIcon({ name }),
    matchStatusBar: (header) => {
      const [r, g, b] = (getComputedStyle(header).color.match(/[\d.]+/g) ?? []).map(Number);
      const light = r + g + b > 382;
      if (light === lastLight) return;
      lastLight = light;
      void phone.statusBar({ light });
    },
    mail: {
      open: async (o) => (await phone.openInbox(o)).link,
      join: async (link) => (await phone.joinInbox({ link })).outbox,
      send: async (o) => (await phone.sendMail(o)).sent,
      read: (inboxes) => phone.readMail({ inboxes }),
      clear: (inbox, uids) => phone.clearMail({ inbox, uids }),
      close: (o) => phone.closeInbox(o),
      alerts: async () => (await phone.alertStatus()).alerts,
      askForAlerts: () => phone.askForAlerts(),
    },
    rooms: {
      open: (o) => phone.openRoom(o),
      letIn: (room) => phone.letIntoRoom({ room }),
      shutOut: (o) => phone.shutOutOfRoom(o),
      post: async (room, letters) => {
        const { left } = await phone.postToRoom({
          room,
          letters: letters.map(({ lines, ...l }) => ({
            ...l,
            ...(lines && { lines: JSON.stringify(lines) }),
          })),
        });
        return left ?? null;
      },
      read: async (rooms) => (await phone.readRooms({ rooms })).pages,
      close: (room) => phone.closeRoom({ room }),
    },
  });

  window.onUnlock = (owned) => setUnlock({ owned });
  window.onOpen = goTo;
  window.onMail = queueCatchUp;
  void phone.openedTo().then(({ path }) => goTo(path));
  nativeExtras()!
    .shop.refresh()
    .catch((err) => console.error(err));

  // In this order: a lost ledger has to be back before anything is added to it.
  catchingUp = bringBackLostLedger()
    .catch((err) => console.error(err))
    .then(() => {
      keepCopy();
      startCourier();
      void syncAllNativeReminders();
    });
  queueCatchUp();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") queueCatchUp();
  });
  // Keep the iMessage side and the widgets up to date as things change here.
  keepWritten(buildSnapshot, (json) => phone.writeSnapshot({ json }));
  const redraw = keepWritten(buildBoard, (json) => phone.writeBoard({ json }));
  keepWritten(buildBrief, (json) => phone.writeGroups({ json }));
  watchUnlock(redraw);
  // Interest adds up by the day, so a new day can change the numbers by itself.
  document.addEventListener("visibilitychange", redraw);
}

/** Write something down whenever what it's built from changes. Returns a way to
 *  check again for changes the database can't announce. */
function keepWritten(build: () => Promise<object>, write: (json: string) => Promise<void>) {
  let written = "";
  const next = (value: object) => {
    const json = JSON.stringify(value);
    if (json === written) return;
    written = json;
    void write(json);
  };
  const error = (err: unknown) => console.error(err);
  liveQuery(build).subscribe({ next, error });
  return () => void build().then(next, error);
}
