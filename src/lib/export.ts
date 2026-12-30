// Backup + restore. Because all data is on-device, export/import IS the backup
// mechanism — this is how a user survives a phone swap. Everything round-trips,
// including receipt photos (as base64, since JSON can't hold binary).

import { db } from "../db/db";
import { APP_NAME } from "./brand";
import type {
  Deal,
  Debt,
  Favor,
  Payment,
  Person,
  Receipt,
  Reminder,
  Repeat,
  Settings,
  Split,
  Trip,
  TripExpense,
  TripSettlement,
} from "../db/models";

/** A receipt with its photo encoded for JSON. */
export type BackupReceipt = Omit<Receipt, "imageBlob"> & {
  imageType: string;
  imageBase64: string;
};

const BACKUP_VERSION = 4;

export interface TallyBackup {
  format: "tally-backup";
  version: number;
  exportedAt: number;
  people: Person[];
  debts: Debt[];
  payments: Payment[];
  reminders: Reminder[];
  settings: Settings[];
  trips: Trip[];
  tripExpenses: TripExpense[];
  tripSettlements: TripSettlement[];
  /** This and below: absent in backups made before version 3. */
  receipts?: BackupReceipt[];
  deals?: Deal[];
  splits?: Split[];
  /** Absent in backups made before version 4. */
  favors?: Favor[];
  repeats?: Repeat[];
}

async function encodeReceipt({ imageBlob, ...rest }: Receipt): Promise<BackupReceipt> {
  const bytes = new Uint8Array(await imageBlob.arrayBuffer());
  let binary = "";
  // Chunked: spreading a whole photo into one call overflows the stack.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { ...rest, imageType: imageBlob.type, imageBase64: btoa(binary) };
}

function decodeReceipt({ imageType, imageBase64, ...rest }: BackupReceipt): Receipt {
  const bytes = Uint8Array.from(atob(imageBase64), (c) => c.charCodeAt(0));
  return { ...rest, imageBlob: new Blob([bytes], { type: imageType }) };
}

export async function buildBackup(): Promise<TallyBackup> {
  const [people, debts, payments, reminders, settings, trips, tripExpenses, tripSettlements, receipts, deals, splits, favors, repeats] =
    await Promise.all([
      db.people.toArray(),
      db.debts.toArray(),
      db.payments.toArray(),
      db.reminders.toArray(),
      db.settings.toArray(),
      db.trips.toArray(),
      db.tripExpenses.toArray(),
      db.tripSettlements.toArray(),
      db.receipts.toArray(),
      db.deals.toArray(),
      db.splits.toArray(),
      db.favors.toArray(),
      db.repeats.toArray(),
    ]);
  return {
    format: "tally-backup",
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    people,
    debts,
    payments,
    reminders,
    settings,
    trips,
    tripExpenses,
    tripSettlements,
    receipts: await Promise.all(receipts.map(encodeReceipt)),
    deals,
    splits,
    favors,
    repeats,
  };
}

/** Trigger a JSON file download in the browser. On native this is where the
 *  Capacitor Share/Filesystem path plugs in (Phase 5). */
export async function downloadBackup(): Promise<void> {
  const backup = await buildBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `tally-backup-${stamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function isBackup(value: unknown): value is TallyBackup {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as TallyBackup).format === "tally-backup"
  );
}

/**
 * Replace all local data with the contents of a backup file. Destructive by
 * design (a restore, not a merge) — the caller confirms with the user first.
 */
export async function restoreBackup(json: string): Promise<void> {
  const parsed: unknown = JSON.parse(json);
  if (!isBackup(parsed)) {
    throw new Error(`This file isn't a ${APP_NAME} backup.`);
  }
  if (parsed.version > BACKUP_VERSION) {
    throw new Error(`This backup is from a newer version of ${APP_NAME}. Update the app first.`);
  }
  // Decoded before the transaction opens so a damaged photo can't leave the
  // database half replaced.
  const receipts = (parsed.receipts ?? []).map(decodeReceipt);
  await db.transaction(
    "rw",
    [
      db.people,
      db.debts,
      db.payments,
      db.reminders,
      db.settings,
      db.trips,
      db.tripExpenses,
      db.tripSettlements,
      db.receipts,
      db.deals,
      db.splits,
      db.favors,
      db.repeats,
    ],
    async () => {
      await Promise.all([
        db.people.clear(),
        db.debts.clear(),
        db.payments.clear(),
        db.reminders.clear(),
        db.settings.clear(),
        db.trips.clear(),
        db.tripExpenses.clear(),
        db.tripSettlements.clear(),
        // Always cleared, even for a backup with no photos: the old ones would
        // otherwise attach themselves to whichever restored debt reuses their id.
        db.receipts.clear(),
        db.deals.clear(),
        db.splits.clear(),
        db.favors.clear(),
        db.repeats.clear(),
      ]);
      await db.people.bulkAdd(parsed.people ?? []);
      await db.debts.bulkAdd(parsed.debts ?? []);
      await db.payments.bulkAdd(parsed.payments ?? []);
      await db.reminders.bulkAdd(
        // Notification ids belong to the device the backup was made on.
        (parsed.reminders ?? []).map((r) => ({ ...r, notificationId: undefined })),
      );
      await db.settings.bulkAdd(parsed.settings ?? []);
      // Older (v1) backups predate trips — fall back to empty.
      await db.trips.bulkAdd(parsed.trips ?? []);
      await db.tripExpenses.bulkAdd(parsed.tripExpenses ?? []);
      await db.tripSettlements.bulkAdd(parsed.tripSettlements ?? []);
      await db.receipts.bulkAdd(receipts);
      await db.deals.bulkAdd(parsed.deals ?? []);
      await db.splits.bulkAdd(parsed.splits ?? []);
      await db.favors.bulkAdd(parsed.favors ?? []);
      await db.repeats.bulkAdd(parsed.repeats ?? []);
    },
  );
}
