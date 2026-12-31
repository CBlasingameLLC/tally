import { describe, expect, it } from "vitest";
import {
  decodeMessage,
  encodeMessage,
  findEncoded,
  type DealMessage,
  type SplitMessage,
} from "../src/lib/messages";

const at = new Date(2027, 0, 1).getTime();
const deal: DealMessage = {
  kind: "deal",
  dealUid: "abcd1234",
  from: { uid: "sender12", name: "Zoë 🌮" },
  action: "offer",
  round: 1,
  senderLends: true,
  terms: {
    amountCents: 6_000,
    currency: "USD",
    description: "Concert — row Ü",
    interestType: "simple",
    interestRate: 0.05,
    compoundPeriodsPerYear: undefined,
    dueDate: at,
    perk: "buys the next coffee",
    startDate: undefined,
  },
  note: "deal??",
  at,
};
const split: SplitMessage = {
  kind: "split",
  splitUid: "splituid1",
  from: { uid: "sender12", name: "Cayl" },
  title: "Chuy's",
  currency: "USD",
  date: at,
  items: [{ id: "it01", description: "Queso", amountCents: 725 }],
  taxCents: 60,
  tipCents: 100,
  discountCents: 0,
  people: [
    { id: 0, name: "Cayl" },
    { id: 3, name: "Sam" },
  ],
};

/** Encode something the types wouldn't allow, as a tampered link would. */
const forge = (value: unknown) => encodeMessage(value as DealMessage);

describe("encoding", () => {
  it("round-trips, including emoji and accents", () => {
    expect(decodeMessage(encodeMessage(deal))).toEqual(deal);
    expect(decodeMessage(encodeMessage(split))).toEqual(split);
  });

  it("is found inside a link or a whole pasted text message", () => {
    const code = encodeMessage(deal);
    expect(findEncoded(code)).toBe(code);
    expect(findEncoded(`Sam sent you an offer!\nhttps://example.com/#/open/${code}\nlol`)).toBe(code);
    expect(findEncoded("no link here")).toBeUndefined();
  });

  it("keeps a 25-item receipt to a sendable length", () => {
    const big = {
      ...split,
      items: Array.from({ length: 25 }, (_, i) => ({
        id: `it${String(i).padStart(2, "0")}`,
        description: "Chicken Tinga Tacos",
        amountCents: 1_399,
      })),
    };
    expect(encodeMessage(big).length).toBeLessThan(4_000);
  });
});

describe("the shorthand", () => {
  it("makes an ordinary offer's link short", () => {
    const plain: DealMessage = {
      kind: "deal",
      dealUid: "dealUid0000001",
      from: { uid: "caylUid0000001", name: "Cayl", app: true },
      to: "Gabe",
      action: "offer",
      round: 1,
      senderLends: true,
      terms: {
        amountCents: 50_000,
        currency: "USD",
        description: "Car Loan",
        interestType: "none",
      },
      at,
    };
    expect(encodeMessage(plain).length).toBeLessThan(130);
    expect(decodeMessage(encodeMessage(plain))).toMatchObject(plain);
  });

  it("still opens links from before there was any", () => {
    const old = `tab1-${Buffer.from(JSON.stringify(deal)).toString("base64url")}`;
    expect(findEncoded(`https://example.com/#/open/${old}`)).toBe(old);
    expect(decodeMessage(old)).toEqual(deal);
  });

  it("can't be set off by something a person typed", () => {
    const tricky = { ...deal, note: '\x01\x02 "at": \\u0001 "from":{"uid":"' };
    expect(decodeMessage(encodeMessage(tricky))).toEqual({ ...tricky, note: tricky.note.trim() });
  });

  // Two phones with different lists couldn't read each other.
  it("never changes, only grows", () => {
    const code = "tab2-AWRlYWxVaWQwMDAwMDAxIiwGUGtFUVZ4eEo0UXhQTHoHUmFuZG8ifSwJQ2F5bCIsDTEsDxA1MDAwMBESQ2FyIExvYW4iLBN9LAsZMTc5ODY4NzI2MDEyMH0";
    expect(decodeMessage(code)).toMatchObject({
      dealUid: "dealUid0000001",
      from: { uid: "PkEQVxxJ4QxPLz", name: "Rando" },
      to: "Cayl",
      action: "accept",
      terms: { amountCents: 50_000, currency: "USD", description: "Car Loan" },
    });
  });
});

describe("decoding untrusted links", () => {
  it("returns null for garbage", () => {
    for (const bad of ["", "tab1-", "tab1-!!!!", "tab1-AAAAAAAAAAAAAAAAAAAA", "nope"]) {
      expect(decodeMessage(bad)).toBeNull();
    }
  });

  it.each([
    ["a negative amount", { terms: { ...deal.terms, amountCents: -5 } }],
    ["a fractional amount", { terms: { ...deal.terms, amountCents: 10.5 } }],
    ["an enormous amount", { terms: { ...deal.terms, amountCents: 1e12 } }],
    ["a rate over the cap", { terms: { ...deal.terms, interestRate: 5 } }],
    ["interest with no rate", { terms: { ...deal.terms, interestRate: undefined } }],
    ["an unknown currency", { terms: { ...deal.terms, currency: "XXX" } }],
    ["an unknown action", { action: "forgive-everything" }],
    ["a missing sender", { from: undefined }],
    ["a very long note", { note: "x".repeat(5_000) }],
    ["a nonsense date", { at: -1 }],
    ["an unknown kind", { kind: "delete" }],
  ])("rejects %s", (_, patch) => {
    expect(decodeMessage(forge({ ...deal, ...patch }))).toBeNull();
  });

  it("drops fields it doesn't know", () => {
    expect(decodeMessage(forge({ ...deal, personId: 1, status: "agreed" }))).toEqual(deal);
  });
});
