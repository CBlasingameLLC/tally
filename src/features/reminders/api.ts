import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Debt, Reminder } from "../../db/models";
import {
  getReminderScheduler,
  hasReminderScheduler,
  nextOccurrence,
  normalizeRecurrence,
  notificationTime,
  reminderStatus,
  type DueStatus,
  type Recurrence,
} from "../../lib/reminders";
import { debtOutstandingCents } from "../../lib/debtMath";
import { APP_NAME } from "../../lib/brand";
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

/** Notification wording for a debt, using what's still owed on the day it
 *  fires — not the original amount. */
async function buildNotificationText(
  debt: Debt,
  at: number,
): Promise<{ title: string; body: string }> {
  const person = await db.people.get(debt.personId);
  const payments = await db.payments.where("debtId").equals(debt.id!).toArray();
  const who = person?.name ?? "someone";
  const amount = formatMoney(
    Math.max(0, debtOutstandingCents(debt, payments, at)),
    debt.currency,
  );
  const verb = debt.direction === "iOwe" ? `You owe ${who}` : `${who} owes you`;
  return { title: `${APP_NAME} reminder`, body: `${verb} ${amount}` };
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

/**
 * Bring the OS notifications for a debt in line with its reminders: cancel
 * whatever was scheduled and, if the debt is still open, schedule each one
 * again with the current amount. Call after anything that changes a debt's
 * balance, status, or reminders. No-op where there's no native scheduler.
 */
export async function syncNativeReminders(debtId: number): Promise<void> {
  const s = getReminderScheduler();
  if (!s) return;
  const debt = await db.debts.get(debtId);
  for (const reminder of await db.reminders.where("debtId").equals(debtId).toArray()) {
    await cancelNative(reminder);
    let notificationId: number | undefined;
    const at = notificationTime(reminder.dueDate);
    if (debt?.status === "open" && at !== null) {
      const { title, body } = await buildNotificationText(debt, at);
      notificationId = await s.schedule({ id: reminder.id!, title, body, at });
    }
    await db.reminders.update(reminder.id!, { notificationId });
  }
}

/** Delete every reminder on these debts, cancelling their notifications too. */
export async function removeRemindersForDebts(debtIds: number[]): Promise<void> {
  if (debtIds.length === 0) return;
  const reminders = await db.reminders.where("debtId").anyOf(debtIds).toArray();
  for (const reminder of reminders) await cancelNative(reminder);
  await db.reminders.bulkDelete(reminders.map((r) => r.id!));
}

/** Cancel every scheduled notification — before a restore replaces the table
 *  that knows their ids. */
export async function cancelAllNativeReminders(): Promise<void> {
  for (const reminder of await db.reminders.toArray()) await cancelNative(reminder);
}

/** Schedule notifications for every reminder — after a restore. */
export async function syncAllNativeReminders(): Promise<void> {
  if (!hasReminderScheduler()) return;
  const reminders = await db.reminders.toArray();
  for (const debtId of new Set(reminders.map((r) => r.debtId))) {
    await syncNativeReminders(debtId);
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
    anchorDay:
      recurrence === "monthly" || recurrence === "yearly"
        ? new Date(dueDate).getDate()
        : undefined,
    createdAt: Date.now(),
  });
  await syncNativeReminders(debtId);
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
    reminder.anchorDay,
  );
  if (next === null) {
    await deleteReminder(id);
    return;
  }
  await db.reminders.update(id, { dueDate: next });
  await syncNativeReminders(reminder.debtId);
}

/** One-shot read of reminders on open debts that are due today or overdue
 *  (for notifying). */
export async function dueReminders(now: number = Date.now()): Promise<Reminder[]> {
  const due: Reminder[] = [];
  for (const r of await db.reminders.toArray()) {
    if (reminderStatus(r.dueDate, now) === "upcoming") continue;
    const debt = await db.debts.get(r.debtId);
    if (debt?.status === "open") due.push(r);
  }
  return due;
}
