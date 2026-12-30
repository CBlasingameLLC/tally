// Exercises the feature layer against a real (in-memory) IndexedDB. The bugs
// covered here all lived between tables, where the pure-math tests can't see.

import "fake-indexeddb/auto";
import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { db, updateSettings } from "../src/db/db";
import { ME_ID, type Debt, type Repeat } from "../src/db/models";
import { overallSummary, personNets } from "../src/features/balances";
import { addDebt, deleteDebt, setDebtStatus } from "../src/features/debts/api";
import { addFavor, setFavorDone } from "../src/features/favors/api";
import { addPayment, deletePayment } from "../src/features/payments/api";
import { addPerson, deletePerson } from "../src/features/people/api";
import { addReceipt } from "../src/features/receipts/api";
import {
  addReminder,
  dueReminders,
} from "../src/features/reminders/api";
import { addRepeat, deleteRepeat, postDueRepeats } from "../src/features/repeats/api";
import {
  addTrip,
  addTripExpense,
  removeTripParticipant,
} from "../src/features/trips/api";
import { buildBackup, restoreBackup } from "../src/lib/export";
import { setReminderScheduler, type ScheduledReminder } from "../src/lib/reminders";

const DAY = 86_400_000;
const photo = (content: string) => new Blob([content], { type: "image/jpeg" });

function lend(personId: number, overrides: Partial<Debt> = {}): Promise<number> {
  return addDebt({
    personId,
    direction: "owedToMe",
    principalCents: 10_000,
    currency: "USD",
    openedAt: Date.now(),
    interestType: "none",
    ...overrides,
  });
}

async function groupWith(personId: number, currency = "USD"): Promise<number> {
  const tripId = await addTrip({
    name: "Roommates",
    currency,
    participantIds: [ME_ID, personId],
  });
  await addTripExpense({
    tripId,
    description: "Rent",
    totalCents: 100_000,
    paidByParticipantId: ME_ID,
    date: Date.now(),
    splitMode: "equal",
    splits: [
      { participantId: ME_ID, amountCents: 50_000 },
      { participantId: personId, amountCents: 50_000 },
    ],
  });
  return tripId;
}

beforeEach(async () => {
  setReminderScheduler(null);
  await db.delete();
  await db.open();
});

describe("group balances and currency", () => {
  it("keep the group's own currency when the default currency changes", async () => {
    const sam = await addPerson("Sam");
    await groupWith(sam, "USD");
    await updateSettings({ defaultCurrency: "JPY" });

    expect(await personNets(sam)).toEqual([{ currency: "USD", netCents: 50_000 }]);
    const summary = await overallSummary();
    expect(summary.find((s) => s.currency === "USD")?.netCents).toBe(50_000);
    expect(summary.find((s) => s.currency === "JPY")?.netCents).toBe(0);
  });
});

describe("payments", () => {
  it("settle a debt when they cover it exactly, and freeze it there", async () => {
    const alex = await addPerson("Alex");
    const opened = Date.now() - 365 * DAY;
    const id = await lend(alex, {
      openedAt: opened,
      interestType: "simple",
      interestRate: 0.1,
    });
    await addPayment(id, 10_000, opened);
    expect((await db.debts.get(id))?.status).toBe("settled");
    expect(await personNets(alex)).toEqual([{ currency: "USD", netCents: 0 }]);
  });

  it("reopen the debt when the payment that cleared it is deleted", async () => {
    const id = await lend(await addPerson("Alex"));
    const payment = await addPayment(id, 10_000, Date.now());
    await deletePayment(payment);
    const debt = await db.debts.get(id);
    expect(debt?.status).toBe("open");
    expect(debt?.settledAt).toBeUndefined();
  });

  it("leave a debt alone that was settled by hand with money still owed", async () => {
    const id = await lend(await addPerson("Alex"));
    const payment = await addPayment(id, 2_000, Date.now());
    await setDebtStatus(id, "settled");
    await deletePayment(payment);
    expect((await db.debts.get(id))?.status).toBe("settled");
  });

  it("keep an overpaid debt open so the credit isn't lost", async () => {
    const alex = await addPerson("Alex");
    await addPayment(await lend(alex), 12_000, Date.now());
    expect(await personNets(alex)).toEqual([{ currency: "USD", netCents: -2_000 }]);
  });
});

describe("deleting", () => {
  it("a debt deletes its receipt photo", async () => {
    const id = await lend(await addPerson("Alex"));
    await addReceipt({ debtId: id, imageBlob: photo("a") });
    await deleteDebt(id);
    expect(await db.receipts.count()).toBe(0);
  });

  it("a person is refused while a group's math depends on them", async () => {
    const sam = await addPerson("Sam");
    const tripId = await groupWith(sam);
    await expect(deletePerson(sam)).rejects.toThrow("Roommates");
    await expect(removeTripParticipant(tripId, sam)).rejects.toThrow();
    expect(await db.people.get(sam)).toBeDefined();
  });

  it("a person cleans up their debts, photos, and idle group memberships", async () => {
    const sam = await addPerson("Sam");
    const debtId = await lend(sam);
    await addReceipt({ debtId, imageBlob: photo("a") });
    await addPayment(debtId, 500, Date.now());
    const tripId = await addTrip({
      name: "Planned",
      currency: "USD",
      participantIds: [ME_ID, sam],
    });
    await deletePerson(sam);
    expect(await db.debts.count()).toBe(0);
    expect(await db.payments.count()).toBe(0);
    expect(await db.receipts.count()).toBe(0);
    expect((await db.trips.get(tripId))?.participantIds).toEqual([ME_ID]);
  });
});

describe("receipts", () => {
  it("replace the previous photo instead of hiding behind it", async () => {
    const debtId = await lend(await addPerson("Alex"));
    await addReceipt({ debtId, imageBlob: photo("old") });
    await addReceipt({ debtId, imageBlob: photo("new") });
    const stored = await db.receipts.where("debtId").equals(debtId).toArray();
    expect(stored).toHaveLength(1);
  });
});

describe("backup", () => {
  it("round-trips receipt photos", async () => {
    const debtId = await lend(await addPerson("Alex"));
    await addReceipt({ debtId, imageBlob: photo("pretend jpeg") });
    const json = JSON.stringify(await buildBackup());
    await db.receipts.clear();
    await restoreBackup(json);
    const [receipt] = await db.receipts.toArray();
    expect(receipt.debtId).toBe(debtId);
    expect(receipt.imageBlob.type).toBe("image/jpeg");
    expect(await receipt.imageBlob.text()).toBe("pretend jpeg");
  });

  it("drops current photos when restoring an older backup that has none", async () => {
    const debtId = await lend(await addPerson("Alex"));
    const { receipts: _, ...v2 } = await buildBackup();
    await addReceipt({ debtId, imageBlob: photo("someone else's dinner") });
    await restoreBackup(JSON.stringify({ ...v2, version: 2 }));
    expect(await db.receipts.count()).toBe(0);
    expect(await db.debts.count()).toBe(1);
  });

  it("leaves data alone when a file isn't usable", async () => {
    await addPerson("Alex");
    await expect(restoreBackup("{}")).rejects.toThrow("isn't a Spitshake backup");
    const newer = { ...(await buildBackup()), version: 99 };
    await expect(restoreBackup(JSON.stringify(newer))).rejects.toThrow("newer version");
    expect(await db.people.count()).toBe(1);
  });
});

describe("reminders", () => {
  function fakeScheduler() {
    const scheduled = new Map<number, ScheduledReminder>();
    setReminderScheduler({
      async schedule(r) {
        scheduled.set(r.id, r);
        return r.id;
      },
      async cancel(id) {
        scheduled.delete(id);
      },
    });
    return scheduled;
  }

  it("cancel their notifications when a debt is settled, and restore them on reopening", async () => {
    const scheduled = fakeScheduler();
    const id = await lend(await addPerson("Alex"));
    await addReminder(id, Date.now() + 5 * DAY);
    expect(scheduled.size).toBe(1);
    await setDebtStatus(id, "settled");
    expect(scheduled.size).toBe(0);
    await setDebtStatus(id, "open");
    expect(scheduled.size).toBe(1);
  });

  it("cancel their notifications when a debt is forgiven or deleted", async () => {
    const scheduled = fakeScheduler();
    const alex = await addPerson("Alex");
    const forgiven = await lend(alex);
    const deleted = await lend(alex);
    await addReminder(forgiven, Date.now() + 5 * DAY);
    await addReminder(deleted, Date.now() + 5 * DAY);
    await setDebtStatus(forgiven, "forgiven");
    await deleteDebt(deleted);
    expect(scheduled.size).toBe(0);
    expect(await db.reminders.count()).toBe(0);
  });

  it("mention what's still owed, during the day", async () => {
    const scheduled = fakeScheduler();
    const id = await lend(await addPerson("Alex"));
    await addReminder(id, new Date(2099, 0, 5).getTime());
    await addPayment(id, 4_000, Date.now());
    const [notification] = [...scheduled.values()];
    expect(notification.body).toBe("Alex owes you $60.00");
    expect(new Date(notification.at).getHours()).toBe(9);
  });

  it("aren't reported as due once the debt is closed", async () => {
    const id = await lend(await addPerson("Alex"));
    await addReminder(id, Date.now() - DAY);
    expect(await dueReminders()).toHaveLength(1);
    await setDebtStatus(id, "settled");
    expect(await dueReminders()).toHaveLength(0);
  });
});

describe("upgrading from version 2", () => {
  it("freezes settled debts and clears photos left behind by deleted ones", async () => {
    await db.delete();
    const old = new Dexie("tally");
    old.version(1).stores({
      people: "++id, name, createdAt",
      debts: "++id, personId, status, openedAt",
      payments: "++id, debtId, date",
      receipts: "++id, debtId, paymentId",
      reminders: "++id, debtId, dueDate",
      settings: "++id",
    });
    old.version(2).stores({
      receipts: "++id, debtId, paymentId, tripExpenseId",
      trips: "++id, status, createdAt, *participantIds",
      tripExpenses: "++id, tripId, date",
      tripSettlements: "++id, tripId, date",
    });
    await old.open();
    const paidOn = new Date(2026, 2, 1).getTime();
    await old.table("debts").bulkAdd([
      { id: 1, personId: 1, status: "settled", openedAt: 0, principalCents: 100 },
      { id: 2, personId: 1, status: "open", openedAt: 0, principalCents: 100 },
    ]);
    await old.table("payments").add({ debtId: 1, amountCents: 100, date: paidOn });
    await old.table("receipts").bulkAdd([
      { debtId: 2, imageBlob: photo("kept") },
      { debtId: 77, imageBlob: photo("orphan") },
    ]);
    old.close();

    await db.open();
    expect((await db.debts.get(1))?.settledAt).toBe(paidOn);
    expect((await db.debts.get(2))?.settledAt).toBeUndefined();
    expect((await db.receipts.toArray()).map((r) => r.debtId)).toEqual([2]);
  });
});

describe("favors", () => {
  it("shows what's still owed first and can be undone", async () => {
    const sam = await addPerson("Sam");
    const coffee = await addFavor(sam, "owedToMe", "  a coffee ");
    await addFavor(sam, "iOwe", "a ride");
    expect((await db.favors.get(coffee))!.what).toBe("a coffee");

    await setFavorDone(coffee, true);
    expect((await db.favors.get(coffee))!.doneAt).toBeDefined();
    await setFavorDone(coffee, false);
    expect((await db.favors.get(coffee))!.doneAt).toBeUndefined();
  });

  it("never touches a balance", async () => {
    const sam = await addPerson("Sam");
    await addFavor(sam, "owedToMe", "dinner");
    expect(await personNets(sam)).toEqual([{ currency: "USD", netCents: 0 }]);
  });

  it("forgiving a debt lets them off the favor that sweetened it, not others", async () => {
    const sam = await addPerson("Sam");
    const debtId = await lend(sam);
    const perk = await db.favors.add({
      personId: sam,
      direction: "owedToMe",
      what: "does the dishes",
      debtId,
      createdAt: 1,
    });
    const other = await addFavor(sam, "owedToMe", "a coffee");
    await setDebtStatus(debtId, "forgiven");
    expect((await db.favors.get(perk))!.doneAt).toBeDefined();
    expect((await db.favors.get(other))!.doneAt).toBeUndefined();
  });

  it("goes away with the debt or the person", async () => {
    const sam = await addPerson("Sam");
    const debtId = await lend(sam);
    await db.favors.add({ personId: sam, direction: "owedToMe", what: "x", debtId, createdAt: 1 });
    await deleteDebt(debtId);
    expect(await db.favors.count()).toBe(0);
    await addFavor(sam, "iOwe", "y");
    await deletePerson(sam);
    expect(await db.favors.count()).toBe(0);
  });
});

describe("repeating tabs", () => {
  const rent = (personId: number, startsOn: number, every: Repeat["every"] = "monthly") =>
    addRepeat({
      personId,
      direction: "owedToMe",
      amountCents: 45_000,
      currency: "USD",
      description: "Rent",
      every,
      startsOn,
    });
  const debtsByDate = () => db.debts.orderBy("openedAt").toArray();

  it("puts today's on the tab right away and waits for the next", async () => {
    const sam = await addPerson("Sam");
    const id = await rent(sam, Date.now());
    expect(await personNets(sam)).toEqual([{ currency: "USD", netCents: 45_000 }]);
    expect((await db.repeats.get(id))!.nextAt).toBeGreaterThan(Date.now());
    expect(await postDueRepeats()).toBe(0);
  });

  it("holds off until the first day", async () => {
    const sam = await addPerson("Sam");
    await rent(sam, Date.now() + 3 * DAY);
    expect(await db.debts.count()).toBe(0);
  });

  it("catches up on missed months, keeping the 31st at month end", async () => {
    const sam = await addPerson("Sam");
    await db.repeats.add({
      personId: sam,
      direction: "iOwe",
      amountCents: 1_000,
      currency: "USD",
      description: "Power",
      every: "monthly",
      nextAt: new Date(2026, 0, 31).getTime(),
      anchorDay: 31,
      createdAt: 1,
    });
    expect(await postDueRepeats(new Date(2026, 3, 1).getTime())).toBe(3);
    expect((await debtsByDate()).map((d) => d.description)).toEqual([
      "Power (Jan 31)",
      "Power (Feb 28)",
      "Power (Mar 31)",
    ]);
  });

  it("charges once even when two catch-ups run together", async () => {
    const sam = await addPerson("Sam");
    await db.repeats.add({
      personId: sam,
      direction: "owedToMe",
      amountCents: 1_000,
      currency: "USD",
      description: "Rent",
      every: "weekly",
      nextAt: Date.now() - DAY,
      anchorDay: 1,
      createdAt: 1,
    });
    const posted = await Promise.all([postDueRepeats(), postDueRepeats()]);
    expect(posted.reduce((a, b) => a + b)).toBe(1);
    expect(await db.debts.count()).toBe(1);
  });

  it("stopping it leaves what's already on the tab", async () => {
    const sam = await addPerson("Sam");
    await deleteRepeat(await rent(sam, Date.now()));
    expect(await db.debts.count()).toBe(1);
    expect(await db.repeats.count()).toBe(0);
  });

  it("survives a backup, along with favors", async () => {
    const sam = await addPerson("Sam");
    await rent(sam, Date.now());
    await addFavor(sam, "iOwe", "a ride");
    const json = JSON.stringify(await buildBackup());
    await db.repeats.clear();
    await db.favors.clear();
    await restoreBackup(json);
    expect((await db.repeats.toArray())[0].description).toBe("Rent");
    expect((await db.favors.toArray())[0].what).toBe("a ride");
  });
});
