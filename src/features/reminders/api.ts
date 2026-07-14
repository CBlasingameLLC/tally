import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Debt, Reminder } from "../../db/models";
import {
  getReminderScheduler,
  hasReminderScheduler,
  nextOccurrence,
  normalizeRecurrence,
  reminderStatus,
  type DueStatus,
  type Recurrence,
} from "../../lib/reminders";
import { formatMoney } from "../../lib/format";

/** A reminder plus the debt/person it belongs to, for the cross-debt due list. */
export interface ReminderView {
  reminder: Reminder;
  debt: Debt;
  personName: string;
  status: DueStatus;
}

export function useRemindersForDebt(
  debtId: number | undefined,
): Reminder[] | undefined {
  return useLiveQuery(
    () =>
      debtId === undefined
        ? []
        : db.reminders.where("debtId").equals(debtId).sortBy("dueDate"),
    [debtId],
  );
}

/**
 * Every reminder attached to a still-open debt, oldest due-date first, joined
 * with its debt and person for display. Powers the Home "Reminders" section.
 */
export function useUpcomingReminders(): ReminderView[] | undefined {
  return useLiveQuery(async () => {
    const reminders = await db.reminders.orderBy("dueDate").toArray();
    const views: ReminderView[] = [];
    for (const reminder of reminders) {
      const debt = await db.debts.get(reminder.debtId);
      if (!debt || debt.status !== "open") continue;
      const person = await db.people.get(debt.personId);
      views.push({
        reminder,
        debt,
        personName: person?.name ?? "Someone",
        status: reminderStatus(reminder.dueDate),
      });
    }
    return views;
  });
}

async function buildNotificationText(
  debtId: number,
): Promise<{ title: string; body: string }> {
  const debt = await db.debts.get(debtId);
  const person = debt ? await db.people.get(debt.personId) : undefined;
  const who = person?.name ?? "someone";
  const amount = debt ? formatMoney(debt.principalCents, debt.currency) : "";
  const verb = debt?.direction === "iOwe" ? `You owe ${who}` : `${who} owes you`;
  return {
    title: "Tally reminder",
    body: debt ? `${verb} ${amount}` : "A payment is due.",
  };
}

/** Schedule the OS notification when a native scheduler is present (no-op on web). */
async function scheduleNative(reminder: Reminder): Promise<void> {
  const s = getReminderScheduler();
  if (!s || reminder.id === undefined) return;
  const { title, body } = await buildNotificationText(reminder.debtId);
  const notificationId = await s.schedule({
    id: reminder.id,
    title,
    body,
    at: reminder.dueDate,
  });
  if (notificationId !== undefined) {
    await db.reminders.update(reminder.id, { notificationId });
  }
}

async function cancelNative(reminder: Reminder): Promise<void> {
  const s = getReminderScheduler();
  if (!s || reminder.notificationId === undefined) return;
  try {
    await s.cancel(reminder.notificationId);
  } catch {
    // Best-effort; a stale platform notification is harmless.
  }
}

export async function addReminder(
  debtId: number,
  dueDate: number,
  recurrence: Recurrence = "none",
): Promise<number> {
  const id = await db.reminders.add({
    debtId,
    dueDate,
    recurrence: recurrence === "none" ? undefined : recurrence,
    createdAt: Date.now(),
  });
  if (hasReminderScheduler()) {
    const reminder = await db.reminders.get(id);
    if (reminder) await scheduleNative(reminder);
  }
  return id;
}

export async function deleteReminder(id: number): Promise<void> {
  const reminder = await db.reminders.get(id);
  if (reminder) await cancelNative(reminder);
  await db.reminders.delete(id);
}

/**
 * Mark a reminder handled. A recurring reminder rolls forward to its next due
 * date (and reschedules); a one-off is removed.
 */
export async function completeReminder(id: number): Promise<void> {
  const reminder = await db.reminders.get(id);
  if (!reminder) return;
  const next = nextOccurrence(
    reminder.dueDate,
    normalizeRecurrence(reminder.recurrence),
  );
  await cancelNative(reminder);
  if (next === null) {
    await db.reminders.delete(id);
    return;
  }
  await db.reminders.update(id, { dueDate: next, notificationId: undefined });
  const updated = await db.reminders.get(id);
  if (updated && hasReminderScheduler()) await scheduleNative(updated);
}

/** One-shot read of reminders that are due today or overdue (for notifying). */
export async function dueReminders(now: number = Date.now()): Promise<Reminder[]> {
  const reminders = await db.reminders.toArray();
  return reminders.filter((r) => {
    const status = reminderStatus(r.dueDate, now);
    return status === "overdue" || status === "dueToday";
  });
}
