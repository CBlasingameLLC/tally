// Quick links out to payment apps. The app never moves money or learns whether
// a payment went through — it opens someone else's app with the details filled
// in, and the people involved confirm it afterwards.

import type { PayHandles } from "../db/models";

export type PayMethod = "venmo" | "cashapp" | "zelle" | "applecash";

export const PAY_METHOD_LABELS: Record<PayMethod, string> = {
  venmo: "Venmo",
  cashapp: "Cash App",
  zelle: "Zelle",
  applecash: "Apple Cash",
};

/** Strip what people naturally paste: @name, $name, or a whole profile URL. */
export function normalizeHandle(input: string): string | undefined {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/(www\.)?(account\.)?(venmo\.com\/(u\/)?|cash\.app\/)/i, "")
    .replace(/[/?#].*$/, "")
    .replace(/^[@$]+/, "");
  return /^[A-Za-z0-9_-]{1,40}$/.test(cleaned) ? cleaned : undefined;
}

/** A US phone number as +1XXXXXXXXXX, an international one as typed, or an
 *  email — the things Zelle and Messages can address. */
export function normalizeContact(input: string): string | undefined {
  const trimmed = input.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return trimmed.toLowerCase();
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+") && digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return undefined;
}

export interface PayOption {
  method: PayMethod;
  label: string;
  /** Opens the other app. Absent when there's nothing to open (Zelle lives
   *  inside each bank's own app). */
  url?: string;
  /** Text worth copying first, when the other app can't be prefilled. */
  copy?: string;
  hint: string;
}

/**
 * Ways to pay someone, given their handles. All four services only handle US
 * dollars, so there are none for other currencies.
 *
 * Venmo no longer documents its link format, so this uses the profile form: if
 * the amount or note is ever ignored, it still opens the right person.
 */
export function payOptions(
  handles: PayHandles | undefined,
  amountCents: number,
  currency: string,
  note: string,
): PayOption[] {
  if (!handles || currency !== "USD" || amountCents <= 0) return [];
  const amount = (amountCents / 100).toFixed(2);
  const options: PayOption[] = [];
  if (handles.venmo) {
    const query = `txn=pay&amount=${amount}&note=${encodeURIComponent(note)}`;
    options.push({
      method: "venmo",
      label: PAY_METHOD_LABELS.venmo,
      url: `https://venmo.com/${handles.venmo}?${query}`,
      hint: `@${handles.venmo}`,
    });
  }
  if (handles.cashtag) {
    options.push({
      method: "cashapp",
      label: PAY_METHOD_LABELS.cashapp,
      url: `https://cash.app/$${handles.cashtag}/${amount}`,
      hint: `$${handles.cashtag}`,
    });
  }
  if (handles.phone && !handles.phone.includes("@")) {
    options.push({
      method: "applecash",
      label: PAY_METHOD_LABELS.applecash,
      url: `sms:${handles.phone}`,
      hint: "Opens Messages — tap + then Apple Cash",
    });
  }
  const zelle = handles.zelle ?? handles.phone;
  if (zelle) {
    options.push({
      method: "zelle",
      label: PAY_METHOD_LABELS.zelle,
      copy: zelle,
      hint: `Copies ${zelle} — paste it in your bank's app`,
    });
  }
  return options;
}

/** The same options as lines of text, for a message to someone who owes you. */
export function payLines(
  handles: PayHandles | undefined,
  amountCents: number,
  currency: string,
  note: string,
): string[] {
  return payOptions(handles, amountCents, currency, note)
    .filter((o) => o.method !== "applecash")
    .map((o) => `${o.label}: ${o.url ?? o.copy}`);
}
