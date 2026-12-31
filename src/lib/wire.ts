// How anything two phones say to each other is packed, and the tools for reading
// it back. What gets said is in lib/messages.ts and lib/room.ts.
//
// Everything read here came from outside the app, so each reader hands back a
// clean value or throws, and whoever calls it turns a throw into "unreadable".

import { CURRENCIES } from "./currency";

const PREFIX = "tab2-";
/** Before SHORTHAND. Links like this are still out there. */
const FIRST_PREFIX = "tab1-";
const MAX_CENTS = 100_000_000; // $1M — far beyond friends, short of overflow

// ---------- Encoding ----------

function toBase64Url(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Uint8Array.from(binary, (c) => c.charCodeAt(0)),
  );
}

// The stretches of JSON every message repeats, each swapped for one control
// character, which makes links less than half as long. JSON never contains a
// raw control character, so nothing a person types can be mistaken for one.
//
// This is part of the format: both phones need the same list in the same order.
// Add to the end, never edit.
const SHORTHAND = [
  '{"kind":"deal","dealUid":"',
  '{"kind":"payment",',
  '{"kind":"close",',
  '{"kind":"split","splitUid":"',
  '{"kind":"picks","splitUid":"',
  '"from":{"uid":"',
  '","name":"',
  '","app":true},',
  '"to":"',
  '"action":"offer",',
  '"action":"accept",',
  '"action":"decline",',
  '"round":',
  '"senderLends":true,',
  '"senderLends":false,',
  '"terms":{"amountCents":',
  ',"currency":"USD",',
  '"description":"',
  '"interestType":"none"',
  '"interestType":"simple","interestRate":',
  '"dueDate":',
  '"perk":"',
  '"startDate":',
  '"note":"',
  '"at":',
  '"debtUid":"',
  '"paymentUid":"',
  '"date":',
  '","amountCents":',
  '},{"id":"',
  '"taxCents":0,"tipCents":0,"discountCents":0,',
];

const shorten = (json: string) =>
  SHORTHAND.reduce((s, long, i) => s.replaceAll(long, String.fromCharCode(i + 1)), json);

const expand = (short: string) =>
  short.replace(/[\x01-\x1f]/g, (c) => SHORTHAND[c.charCodeAt(0) - 1]);

export const pack = (value: object): string =>
  PREFIX + toBase64Url(shorten(JSON.stringify(value)));

/** What `pack` was given, still unchecked. Throws if it isn't one of ours. */
export function unpack(encoded: string): unknown {
  const short = encoded.startsWith(PREFIX);
  if (!short && !encoded.startsWith(FIRST_PREFIX)) return fail();
  const text = fromBase64Url(encoded.slice(PREFIX.length));
  return JSON.parse(short ? expand(text) : text);
}

// ---------- Validation ----------
//
// Objects are rebuilt field by field so nothing unexpected rides in.

export type Raw = Record<string, unknown>;

export function fail(): never {
  throw new Error("Unreadable message");
}

export function readObject(value: unknown): Raw {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : fail();
}

export function readArray<T>(value: unknown, max: number, read: (item: unknown) => T): T[] {
  return Array.isArray(value) && value.length <= max ? value.map(read) : fail();
}

export function readInt(value: unknown, min: number, max: number): number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max
    ? (value as number)
    : fail();
}

export function readText(value: unknown, max: number): string {
  if (typeof value !== "string") return fail();
  const text = value.trim();
  return text.length > 0 && text.length <= max ? text : fail();
}

export function optional<T>(value: unknown, read: (value: unknown) => T): T | undefined {
  return value === undefined || value === null ? undefined : read(value);
}

export function readOneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  return allowed.includes(value as T) ? (value as T) : fail();
}

export const readUid = (v: unknown) =>
  typeof v === "string" && /^[A-Za-z0-9]{4,32}$/.test(v) ? v : fail();
export const readAmount = (v: unknown) => readInt(v, 1, MAX_CENTS);
export const readExtra = (v: unknown) => readInt(v, 0, MAX_CENTS);
export const readCurrency = (v: unknown) => readOneOf(v, CURRENCIES);
// 2000 through 2100.
export const readDate = (v: unknown) => readInt(v, 946_684_800_000, 4_102_444_800_000);
export const readDescription = (v: unknown) => readText(v, 120);
export const readNote = (v: unknown) => readText(v, 280);

/** Cut to what the other phone will take. Anything longer it would throw out
 *  whole, and nobody would know. */
export const clip = (text: string, max: number): string =>
  text
    .trim()
    .slice(0, max)
    // Half an emoji.
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim();

/** Only ever iCloud's own links: this one gets opened by the phone. */
export function readICloudLink(value: unknown): string {
  const url = new URL(readText(value, 600));
  return url.protocol === "https:" && /^(www\.)?icloud\.com(\.cn)?$/.test(url.hostname) && !url.port
    ? url.href
    : fail();
}
