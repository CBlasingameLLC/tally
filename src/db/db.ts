import Dexie, { type Table } from "dexie";
import type {
  Deal,
  Debt,
  Favor,
  Mail,
  Payment,
  Person,
  Receipt,
  Reminder,
  Repeat,
  Settings,
  Split,
  Trip,
  TripExpense,
  TripOut,
  TripSettlement,
} from "./models";

// Local-only database. Everything lives in the browser's IndexedDB; there's no
// server of ours, and a friend only gets what's sent to them. This is both the
// privacy posture and the whole storage layer — see export/import for the
// backup story.
export class LedgerDB extends Dexie {
  people!: Table<Person, number>;
  debts!: Table<Debt, number>;
  payments!: Table<Payment, number>;
  receipts!: Table<Receipt, number>;
  reminders!: Table<Reminder, number>;
  settings!: Table<Settings, number>;
  trips!: Table<Trip, number>;
  tripExpenses!: Table<TripExpense, number>;
  tripSettlements!: Table<TripSettlement, number>;
  tripOut!: Table<TripOut, number>;
  deals!: Table<Deal, number>;
  splits!: Table<Split, number>;
  favors!: Table<Favor, number>;
  repeats!: Table<Repeat, number>;
  mail!: Table<Mail, number>;

  constructor() {
    // The app's first name. Renaming a database would leave everyone's tabs behind.
    super("tally");
    this.version(1).stores({
      people: "++id, name, createdAt",
      debts: "++id, personId, status, openedAt",
      payments: "++id, debtId, date",
      receipts: "++id, debtId, paymentId",
      reminders: "++id, debtId, dueDate",
      settings: "++id",
    });
    // v2 is purely additive — new trip tables only, no changes to existing
    // stores, so no upgrade function is needed and all v1 data is untouched.
    this.version(2).stores({
      people: "++id, name, createdAt",
      debts: "++id, personId, status, openedAt",
      payments: "++id, debtId, date",
      receipts: "++id, debtId, paymentId, tripExpenseId",
      reminders: "++id, debtId, dueDate",
      settings: "++id",
      trips: "++id, status, createdAt, *participantIds",
      tripExpenses: "++id, tripId, date",
      tripSettlements: "++id, tripId, date",
    });
    // v3 keeps the same stores and repairs data left behind by older versions:
    // settled debts get a freeze date (they used to keep accruing interest),
    // and receipt photos whose debt or expense is gone are removed.
    this.version(3)
      .stores({})
      .upgrade(async (tx) => {
        const payments = await tx.table<Payment>("payments").toArray();
        const lastPaid = new Map<number, number>();
        for (const p of payments) {
          lastPaid.set(p.debtId, Math.max(lastPaid.get(p.debtId) ?? 0, p.date));
        }
        await tx
          .table<Debt>("debts")
          .where("status")
          .equals("settled")
          .modify((debt) => {
            debt.settledAt ??= Math.max(
              lastPaid.get(debt.id!) ?? Date.now(),
              debt.openedAt,
            );
          });

        const debtIds = new Set(await tx.table("debts").toCollection().primaryKeys());
        const expenseIds = new Set(
          await tx.table("tripExpenses").toCollection().primaryKeys(),
        );
        await tx
          .table<Receipt>("receipts")
          .filter(
            (r) =>
              (r.debtId !== undefined && !debtIds.has(r.debtId)) ||
              (r.tripExpenseId !== undefined && !expenseIds.has(r.tripExpenseId)),
          )
          .delete();
      });
    // v4 adds what two phones need to talk about the same thing: shared ids on
    // debts and payments, negotiated deals, and split receipts. Additive.
    this.version(4).stores({
      people: "++id, name, createdAt, remoteUid",
      debts: "++id, uid, personId, splitId, status, openedAt",
      payments: "++id, uid, debtId, date",
      receipts: "++id, debtId, paymentId, tripExpenseId, splitId",
      deals: "++id, &uid, personId, debtId, status",
      splits: "++id, &uid, status, createdAt",
    });
    // v5 adds favors and repeating tabs. Additive.
    this.version(5).stores({
      favors: "++id, personId, debtId",
      repeats: "++id, personId, nextAt",
    });
    // v6 adds what connected friends have sent. Additive.
    this.version(6).stores({ mail: "++id, &uid, personId" });
    // v7 lets a trip be shared: names for things that hold on every phone, and
    // what I've done that the others haven't heard. Additive.
    this.version(7).stores({
      trips: "++id, uid, status, createdAt, *participantIds",
      tripExpenses: "++id, uid, tripId, date",
      tripSettlements: "++id, uid, tripId, date",
      tripOut: "++id, tripId, uid",
    });
  }
}

export const db = new LedgerDB();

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

/**
 * Read-only variant of `getSettings` — falls back to in-memory defaults
 * instead of writing them. Dexie runs `useLiveQuery` callbacks in a
 * read-only transaction, so anything read from inside one (balances.ts,
 * stats.ts) must use this instead of `getSettings`, which self-seeds via a
 * write and would throw `ReadOnlyError` the first time it's called before
 * `ensureSettings()` has run.
 */
export async function peekSettings(): Promise<Settings> {
  return (await db.settings.get(SETTINGS_ID)) ?? DEFAULT_SETTINGS;
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  const current = await getSettings();
  await db.settings.put({ ...current, ...patch, id: SETTINGS_ID });
}
