// Everything the iPhone app adds, plugged into the injection points the shared
// code already has. Loaded only inside the native wrapper, so the website
// carries none of it. The other side is native/ios/App/App/PhonePlugin.swift.

import { liveQuery } from "dexie";
import { db } from "../db/db";
import { APP_NAME } from "../lib/brand";
import type { ChatEvent } from "../lib/chat";
import { buildBackup, restoreBackup } from "../lib/export";
import { setOcrProvider, type OcrTextBox } from "../lib/ocr";
import { setNativeExtras } from "../lib/platform";
import { setReminderScheduler } from "../lib/reminders";
import { buildSnapshot, playChatEvents } from "./chat";
import { syncAllNativeReminders } from "./reminders/api";

interface PhoneCalls {
  recognizeText(o: { image: string }): Promise<{ boxes: OcrTextBox[] }>;
  scanReceipt(): Promise<{ image?: string }>;
  scheduleReminder(o: { id: number; title: string; body: string; at: number }): Promise<void>;
  cancelReminder(o: { id: number }): Promise<void>;
  shareText(o: { text: string }): Promise<{ completed: boolean }>;
  shareFile(o: { name: string; contents: string }): Promise<void>;
  thump(): Promise<void>;
  statusBar(o: { light: boolean }): Promise<void>;
  writeSnapshot(o: { json: string }): Promise<void>;
  /** Oldest first. */
  readEvents(): Promise<{ events: { file: string; json: string }[] }>;
  clearEvents(o: { files: string[] }): Promise<void>;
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

/** One at a time: coming back to the app twice quickly shouldn't overlap. */
let catchingUp = Promise.resolve();
function queueCatchUp(): void {
  catchingUp = catchingUp.then(catchUpWithChat).catch((err) => console.error(err));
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
  setNativeExtras({
    shareText: async (text) => (await phone.shareText({ text })).completed,
    shareFile: (name, contents) => phone.shareFile({ name, contents }),
    scanReceipt: async () => {
      const { image } = await phone.scanReceipt();
      return image ? toBlob(image, "image/jpeg") : undefined;
    },
    thump: () => void phone.thump(),
    matchStatusBar: (header) => {
      const [r, g, b] = (getComputedStyle(header).color.match(/[\d.]+/g) ?? []).map(Number);
      const light = r + g + b > 382;
      if (light === lastLight) return;
      lastLight = light;
      void phone.statusBar({ light });
    },
  });

  // In this order: a lost ledger has to be back before anything is added to it.
  catchingUp = bringBackLostLedger()
    .catch((err) => console.error(err))
    .then(() => {
      keepCopy();
      void syncAllNativeReminders();
    });
  queueCatchUp();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") queueCatchUp();
  });
  // Keep the iMessage side up to date as things change here.
  let written = "";
  liveQuery(buildSnapshot).subscribe({
    next: (snapshot) => {
      const json = JSON.stringify(snapshot);
      if (json === written) return;
      written = json;
      void phone.writeSnapshot({ json });
    },
    error: (err) => console.error(err),
  });
}
