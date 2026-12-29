import { describe, it, expect } from "vitest";
import { linesFromBoxes, parseReceiptText } from "../src/lib/ocr";

const RECEIPT = `WHOLE FOODS MARKET
123 Main St
07/14/2026
Bananas       2.99
Milk          4.50
Subtotal      7.49
Tax           0.62
TOTAL        $8.11
VISA ****1234`;

describe("parseReceiptText", () => {
  it("extracts merchant, total, and date from a typical receipt", () => {
    const r = parseReceiptText(RECEIPT);
    expect(r.merchant).toBe("WHOLE FOODS MARKET");
    expect(r.amountCents).toBe(811);
    expect(r.date).toBe(new Date(2026, 6, 14).getTime());
  });

  it("prefers amounts on total-like lines over larger unrelated numbers", () => {
    const text = "Store\nItem 45.00\nTOTAL 8.11\nCASH 20.00\nCHANGE 11.89";
    expect(parseReceiptText(text).amountCents).toBe(811);
  });

  it("falls back to the largest money value when no total line exists", () => {
    const text = "Corner Shop\nA 3.00\nB 12.50\nC 1.25";
    expect(parseReceiptText(text).amountCents).toBe(1250);
  });

  it("reads ISO and named-month dates", () => {
    expect(parseReceiptText("Shop\n2026-07-14\nTOTAL 1.00").date).toBe(
      new Date(2026, 6, 14).getTime(),
    );
    expect(parseReceiptText("Shop\nJul 14, 2026\nTOTAL 1.00").date).toBe(
      new Date(2026, 6, 14).getTime(),
    );
  });

  it("returns no amount/date when none are present", () => {
    const r = parseReceiptText("Just a note\nno numbers here");
    expect(r.amountCents).toBeUndefined();
    expect(r.date).toBeUndefined();
    expect(r.merchant).toBe("Just a note");
  });

  it("extracts item lines and excludes subtotal/tax/total/card lines", () => {
    const r = parseReceiptText(RECEIPT);
    expect(r.items).toEqual([
      { description: "Bananas", amountCents: 299 },
      { description: "Milk", amountCents: 450 },
    ]);
    expect(r.taxCents).toBe(62);
    expect(r.tipCents).toBeUndefined();
  });

  it("extracts items, tax, and tip from a restaurant-style receipt", () => {
    const text = `Cantina Rosa
Margarita        18.00
Tacos al Pastor   14.50
Guac & Chips      12.00
Subtotal          44.50
Tax                3.78
Tip                8.90
Total             57.18`;
    const r = parseReceiptText(text);
    expect(r.items).toEqual([
      { description: "Margarita", amountCents: 1800 },
      { description: "Tacos al Pastor", amountCents: 1450 },
      { description: "Guac & Chips", amountCents: 1200 },
    ]);
    expect(r.taxCents).toBe(378);
    expect(r.tipCents).toBe(890);
    expect(r.amountCents).toBe(5718);
  });

  it("returns no items when nothing item-like is present", () => {
    const r = parseReceiptText("Store\nTOTAL 8.11\nCASH 20.00\nCHANGE 11.89");
    expect(r.items).toBeUndefined();
  });
});

describe("parseReceiptText on messier receipts", () => {
  it("doesn't mistake printed tip suggestions for a tip", () => {
    const base = "Diner\nBurger 12.99\nTotal 12.99\n";
    expect(parseReceiptText(`${base}Suggested Tip 18% 2.34`).tipCents).toBeUndefined();
    expect(
      parseReceiptText(`${base}18% Tip 2.34\n20% Tip 2.60\n22% Tip 2.86`).tipCents,
    ).toBeUndefined();
    expect(parseReceiptText(`${base}Gratuity 18% 2.34`).tipCents).toBe(234);
  });

  it("reads negative and coupon lines as a discount, not an item", () => {
    for (const line of ["Coupon -3.00", "Comp -$3.00", "Loyalty (3.00)", "Loyalty 3.00-", "Coupon 3.00"]) {
      const r = parseReceiptText(`Shop\nBurger 12.99\n${line}\nSubtotal 12.99\nTotal 9.99`);
      expect(r.discountCents, line).toBe(300);
      expect(r.items, line).toEqual([{ description: "Burger", amountCents: 1299 }]);
      expect(r.amountCents, line).toBe(999);
    }
  });

  it("treats a spaced dash as punctuation", () => {
    expect(parseReceiptText("Shop\nQueso - 7.25\nTotal 7.25").items).toEqual([
      { description: "Queso", amountCents: 725 },
    ]);
  });

  it("ignores cash handed over when finding the total", () => {
    const r = parseReceiptText("Shop\nBurger 12.99\nTotal 12.99\nTotal Tendered 20.00\nChange 7.01");
    expect(r.amountCents).toBe(1299);
    expect(r.items).toHaveLength(1);
  });

  it("uses the line total when a unit price is printed too", () => {
    expect(parseReceiptText("Shop\n2 Tacos @ 4.75 9.50\nTotal 9.50").items).toEqual([
      { description: "2 Tacos", amountCents: 950 },
    ]);
  });

  it("adds separate state and city tax lines together", () => {
    expect(
      parseReceiptText("Shop\nBurger 10.00\nState Tax 0.63\nCity Tax 0.20\nTotal 10.83").taxCents,
    ).toBe(83);
  });
});

describe("linesFromBoxes", () => {
  it("rejoins names and prices read as separate columns", () => {
    // Slightly uneven baselines, listed the way engines often return them:
    // every name first, then every price.
    const left = ["Burger", "2 Tacos", "Queso", "Total"];
    const right = ["12.99", "9.50", "7.25", "29.74"];
    const boxes = [
      ...left.map((text, i) => ({ text, x: 0.1, y: i * 0.05, width: 0.3, height: 0.03 })),
      ...right.map((text, i) => ({ text, x: 0.8, y: i * 0.05 + 0.006, width: 0.1, height: 0.03 })),
    ];
    expect(linesFromBoxes(boxes)).toEqual([
      "Burger 12.99",
      "2 Tacos 9.50",
      "Queso 7.25",
      "Total 29.74",
    ]);
    expect(parseReceiptText(linesFromBoxes(boxes).join("\n")).items).toHaveLength(3);
  });
});
