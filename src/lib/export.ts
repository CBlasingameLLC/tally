// Backup + restore. Because all data is on-device, export/import IS the backup
// mechanism — this is how a user survives a phone swap. Receipts (image blobs)
// are omitted from the JSON backup for now; the core ledger round-trips fully.

import { db } from "../db/db";
import type {
  Debt,
  Payment,
  Person,
  Reminder,
  Settings,
  Trip,
  TripExpense,
  TripSettlement,
} from "../db/models";

export interface TallyBackup {
  format: "tally-backup";
  version: 2;
  exportedAt: number;
  people: Person[];
  debts: Debt[];
  payments: Payment[];
  reminders: Reminder[];
  settings: Settings[];
  trips: Trip[];
  tripExpenses: TripExpense[];
  tripSettlements: TripSettlement[];
}

export async function buildBackup(): Promise<TallyBackup> {
  const [people, debts, payments, reminders, settings, trips, tripExpenses, tripSettlements] =
    await Promise.all([
      db.people.toArray(),
      db.debts.toArray(),
      db.payments.toArray(),
      db.reminders.toArray(),
      db.settings.toArray(),
      db.trips.toArray(),
      db.tripExpenses.toArray(),
      db.tripSettlements.toArray(),
    ]);
  return {
    format: "tally-backup",
    version: 2,
    exportedAt: Date.now(),
    people,
    debts,
    payments,
    reminders,
    settings,
    trips,
    tripExpenses,
    tripSettlements,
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
    throw new Error("This file isn't a Tally backup.");
  }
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
      ]);
      await db.people.bulkAdd(parsed.people ?? []);
      await db.debts.bulkAdd(parsed.debts ?? []);
      await db.payments.bulkAdd(parsed.payments ?? []);
      await db.reminders.bulkAdd(parsed.reminders ?? []);
      await db.settings.bulkAdd(parsed.settings ?? []);
      // Older (v1) backups predate trips — fall back to empty.
      await db.trips.bulkAdd(parsed.trips ?? []);
      await db.tripExpenses.bulkAdd(parsed.tripExpenses ?? []);
      await db.tripSettlements.bulkAdd(parsed.tripSettlements ?? []);
    },
  );
}
