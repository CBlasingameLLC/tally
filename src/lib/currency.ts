// Currency conversion — a display-only "≈ converted" estimate, never part
// of the ledger. Every debt keeps its own currency (features/balances.ts
// never blends currencies together); this module only turns a rate — typed
// in by hand, or fetched once on explicit request — into an estimate on top
// of that ledger truth.
//
// fetchRate() is the only network call anywhere in this app. It's opt-in and
// one-shot: only ever called from an explicit user action (opening the
// calculator, tapping refresh), never automatically or in the background.
// No personal or ledger data is sent — just a currency pair.

import type { FxCache } from "../db/models";

/** Currencies the app offers and accepts. */
export const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "MXN", "INR"];

/** Convert an amount (in cents) by a rate, rounding to the nearest cent. */
export function convert(amountCents: number, rate: number): number {
  return Math.round(amountCents * rate);
}

export interface FetchedRate {
  rate: number;
  fetchedAt: number;
}

const FRANKFURTER_URL = "https://api.frankfurter.app/latest";

/**
 * Fetches today's {base -> quote} rate from Frankfurter (ECB-backed, free,
 * no API key — nothing to embed or leak in client-side PWA code). Throws on
 * network failure or an unsupported currency pair; callers should fall back
 * to letting the user type in a rate manually when this rejects.
 */
export async function fetchRate(base: string, quote: string): Promise<FetchedRate> {
  if (base === quote) return { rate: 1, fetchedAt: Date.now() };
  const url = `${FRANKFURTER_URL}?from=${encodeURIComponent(base)}&to=${encodeURIComponent(quote)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Couldn't fetch an exchange rate right now.");
  const data = await res.json();
  const rate = data?.rates?.[quote];
  if (typeof rate !== "number") {
    throw new Error(`No rate available for ${base} → ${quote}.`);
  }
  return { rate, fetchedAt: Date.now() };
}

/** Human-readable "how long ago" for a cached rate's timestamp. */
export function formatRateAge(fetchedAt: number, now: number = Date.now()): string {
  const mins = Math.round((now - fetchedAt) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * Estimates `amountCents` (in `currency`) converted into `baseCurrency`,
 * using a cached rate if — and only if — it actually covers this pair in
 * either direction. Returns null (never a guess) when there's no usable
 * cached rate, so callers can tell "not converted" apart from "converted to
 * zero."
 */
export function estimateInBase(
  amountCents: number,
  currency: string,
  baseCurrency: string,
  cache: FxCache | undefined,
): number | null {
  if (currency === baseCurrency) return amountCents;
  if (!cache) return null;
  if (cache.base === currency && cache.quote === baseCurrency) {
    return convert(amountCents, cache.rate);
  }
  if (cache.base === baseCurrency && cache.quote === currency) {
    return convert(amountCents, 1 / cache.rate);
  }
  return null;
}
