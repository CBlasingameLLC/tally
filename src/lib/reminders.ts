// Payment reminders.
//
// Reminders are due-date markers attached to a debt. The reliable, permission-
// free behaviour on every platform is the in-app due list (see the feature
// layer + Home): reminders that are overdue or coming up are surfaced whenever
// the app is open. Two optional enhancements layer on top:
//   - Web: if the user grants Notification permission, we raise a Web
//     Notification for anything due while the app is open (browsers can't be
//     trusted to fire notifications in the background).
//   - Native (Capacitor, Phase 5): a real OS scheduler — @capacitor/local-
//     notifications — is registered via `setReminderScheduler` so reminders
//     fire even when the app is closed. The web build carries no native
//     dependency; it just checks whether a scheduler was injected.
//
// The date/status/recurrence math below is pure and unit-tested, independent of
// whichever mechanism ends up delivering the reminder.

export type Recurrence = "none" | "weekly" | "monthly" | "yearly";

export type DueStatus = "overdue" | "dueToday" | "upcoming";

export const DAY_MS = 86_400_000;

/** Local midnight of the day containing `ms`. */
export function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole calendar days from `now` to `dueDate` (negative = in the past). */
export function daysUntilDue(dueDate: number, now: number = Date.now()): number {
  return Math.round((startOfDay(dueDate) - startOfDay(now)) / DAY_MS);
}

export function reminderStatus(
  dueDate: number,
  now: number = Date.now(),
): DueStatus {
  const days = daysUntilDue(dueDate, now);
  if (days < 0) return "overdue";
  if (days === 0) return "dueToday";
  return "upcoming";
}

/** Human phrase for a due date, e.g. "Overdue by 3 days", "Due in 5 days". */
export function describeDue(dueDate: number, now: number = Date.now()): string {
  const days = daysUntilDue(dueDate, now);
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days === -1) return "Overdue by 1 day";
  if (days < 0) return `Overdue by ${-days} days`;
  return `Due in ${days} days`;
}

function addMonths(ms: number, months: number): number {
  const d = new Date(ms);
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  // Clamp to the last day of the target month (e.g. Jan 31 + 1mo -> Feb 28).
  const lastDay = new Date(
    target.getFullYear(),
    target.getMonth() + 1,
    0,
  ).getDate();
  target.setDate(Math.min(day, lastDay));
  target.setHours(d.getHours(), d.getMinutes(), d.getSeconds(), 0);
  return target.getTime();
}

/**
 * The next due date after `dueDate` for a recurring reminder, or null for a
 * one-off ("none"). Used when a reminder is marked done so a recurring one
 * rolls forward instead of vanishing.
 */
export function nextOccurrence(
  dueDate: number,
  recurrence: Recurrence,
): number | null {
  switch (recurrence) {
    case "weekly":
      return dueDate + 7 * DAY_MS;
    case "monthly":
      return addMonths(dueDate, 1);
    case "yearly":
      return addMonths(dueDate, 12);
    default:
      return null;
  }
}

export function normalizeRecurrence(value: string | undefined): Recurrence {
  return value === "weekly" || value === "monthly" || value === "yearly"
    ? value
    : "none";
}

export function recurrenceLabel(recurrence: Recurrence): string {
  switch (recurrence) {
    case "weekly":
      return "Repeats weekly";
    case "monthly":
      return "Repeats monthly";
    case "yearly":
      return "Repeats yearly";
    default:
      return "One-time";
  }
}

// ---------- Native scheduler injection (Capacitor, Phase 5) ----------

export interface ScheduledReminder {
  /** The reminder's own id — reused so the platform can address it. */
  id: number;
  title: string;
  body: string;
  /** When it should fire (epoch ms). */
  at: number;
}

export interface ReminderScheduler {
  /** Schedule a device notification; returns the platform notification id. */
  schedule(reminder: ScheduledReminder): Promise<number | undefined>;
  /** Cancel a previously scheduled notification by its platform id. */
  cancel(notificationId: number): Promise<void>;
}

let scheduler: ReminderScheduler | null = null;

/** Register the platform reminder scheduler (called from the native bootstrap). */
export function setReminderScheduler(s: ReminderScheduler | null): void {
  scheduler = s;
}

export function getReminderScheduler(): ReminderScheduler | null {
  return scheduler;
}

export function hasReminderScheduler(): boolean {
  return scheduler !== null;
}
