import { describe, expect, it } from "vitest";
import { buildNudge, NUDGE_TONES, nudgeCount } from "../src/lib/nudge";
import { normalizeContact, normalizeHandle, payLines, payOptions } from "../src/lib/payLinks";

describe("normalizeHandle", () => {
  it("accepts what people paste", () => {
    for (const input of ["@sam-r", "sam-r", " https://venmo.com/u/sam-r?txn=pay ", "https://account.venmo.com/u/sam-r"]) {
      expect(normalizeHandle(input), input).toBe("sam-r");
    }
    expect(normalizeHandle("$SamR")).toBe("SamR");
    expect(normalizeHandle("https://cash.app/$SamR/20")).toBe("SamR");
  });
  it("rejects what can't be a username", () => {
    for (const input of ["", "sam r", "@", "sam&amount=999", "javascript:alert(1)"]) {
      expect(normalizeHandle(input), input).toBeUndefined();
    }
  });
});

describe("normalizeContact", () => {
  it("normalizes phones and emails", () => {
    expect(normalizeContact("(512) 555-0100")).toBe("+15125550100");
    expect(normalizeContact("1-512-555-0100")).toBe("+15125550100");
    expect(normalizeContact("+44 20 7946 0958")).toBe("+442079460958");
    expect(normalizeContact("Sam@Example.com")).toBe("sam@example.com");
    expect(normalizeContact("555-0100")).toBeUndefined();
  });
});

describe("payOptions", () => {
  const handles = { venmo: "sam-r", cashtag: "SamR", phone: "+15125550100" };

  it("prefills the amount and note", () => {
    const urls = Object.fromEntries(payOptions(handles, 2_050, "USD", "tacos & beer").map((o) => [o.method, o.url]));
    expect(urls.venmo).toBe("https://venmo.com/sam-r?txn=pay&amount=20.50&note=tacos%20%26%20beer");
    expect(urls.cashapp).toBe("https://cash.app/$SamR/20.50");
    expect(urls.applecash).toBe("sms:+15125550100");
    expect(urls.zelle).toBeUndefined();
  });

  it("copies the Zelle contact, falling back to their phone", () => {
    const zelle = (h: object) => payOptions(h, 100, "USD", "").find((o) => o.method === "zelle")?.copy;
    expect(zelle(handles)).toBe("+15125550100");
    expect(zelle({ ...handles, zelle: "sam@example.com" })).toBe("sam@example.com");
  });

  it("offers nothing for other currencies, zero, or unknown handles", () => {
    expect(payOptions(handles, 2_050, "EUR", "")).toEqual([]);
    expect(payOptions(handles, 0, "USD", "")).toEqual([]);
    expect(payOptions(undefined, 2_050, "USD", "")).toEqual([]);
  });
});

describe("buildNudge", () => {
  it("mentions who, how much, and where to pay in every wording", () => {
    for (const { tone } of NUDGE_TONES) {
      for (let variant = 0; variant < nudgeCount(tone); variant++) {
        const text = buildNudge({
          name: "Sam",
          amount: "$20.50",
          description: "tacos",
          tone,
          variant,
          payLines: payLines({ venmo: "cayl" }, 2_050, "USD", "tacos"),
        });
        expect(text).toContain("Sam");
        expect(text).toContain("$20.50 for tacos");
        expect(text).toContain("https://venmo.com/cayl?");
      }
    }
  });
});
