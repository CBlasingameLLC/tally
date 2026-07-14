import Dexie, { type Table } from "dexie";
import type {
  Debt,
  Payment,
  Person,
  Receipt,
  Reminder,
  Settings,
} from "./models";

// Local-only database. Everything lives in the browser's IndexedDB; nothing is
// ever sent to a server. This is both the privacy posture and the whole
// storage layer — see export/import for the backup story.
export class TallyDB extends Dexie {
  people!: Table<Person, number>;
  debts!: Table<Debt, number>;
  payments!: Table<Payment, number>;
  receipts!: Table<Receipt, number>;
  reminders!: Table<Reminder, number>;
  settings!: Table<Settings, number>;

  constructor() {
    super("tally");
    this.version(1).stores({
      people: "++id, name, createdAt",
      debts: "++id, personId, status, openedAt",
      payments: "++id, debtId, date",
      receipts: "++id, debtId, paymentId",
      reminders: "++id, debtId, dueDate",
      settings: "++id",
    });
  }
}

export const db = new TallyDB();

const SETTINGS_ID = 1;

const DEFAULT_SETTINGS: Settings = {
  id: SETTINGS_ID,
  theme: "system",
  defaultCurrency: "USD",
};

/** Read the singleton settings row, creating it with defaults on first run. */
export async function getSettings(): Promise<Settings> {
  const existing = await db.settings.get(SETTINGS_ID);
  if (existing) return existing;
  await db.settings.put(DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const current = await getSettings();
  await db.settings.put({ ...current, ...patch, id: SETTINGS_ID });
}
