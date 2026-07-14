import { describe, it, expect } from "vitest";
import { parseReceiptText } from "../src/lib/ocr";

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
});
