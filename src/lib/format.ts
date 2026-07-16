// Formatting + parsing helpers. Money is stored as integer cents everywhere;
// these are the only places we cross between cents and human-readable strings.

export function formatMoney(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(cents / 100);
}

/** Absolute-value money format, used when direction is shown separately. */
export function formatMoneyAbs(cents: number, currency = "USD"): string {
  return formatMoney(Math.abs(cents), currency);
}

/**
 * Parse a user-typed money string into integer cents. Accepts "$1,234.5",
 * "1234.50", "12" etc. Returns null when nothing numeric is present.
 */
export function parseMoneyToCents(input: string): number | null {
  const cleaned = input.replace(/[^0-9.]/g, "");
  if (cleaned === "" || cleaned === ".") return null;
  const value = Number.parseFloat(cleaned);
  if (Number.isNaN(value)) return null;
  return Math.round(value * 100);
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** yyyy-mm-dd for <input type="date"> values. */
export function toDateInputValue(ms: number): string {
  const d = new Date(ms);
  const offset = d.getTimezoneOffset() * 60_000;
  return new Date(ms - offset).toISOString().slice(0, 10);
}

export function fromDateInputValue(value: string): number {
  // Interpret the date input as local midnight.
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).getTime();
}

export function formatPercent(rate: number): string {
  return `${(rate * 100).toLocaleString("en-US", {
    maximumFractionDigits: 3,
  })}%`;
}
