import { afterEach, describe, expect, it, vi } from "vitest";
import { convert, estimateInBase, fetchRate, formatRateAge } from "../src/lib/currency";
import type { FxCache } from "../src/db/models";

describe("convert", () => {
  it("multiplies and rounds to the nearest cent", () => {
    expect(convert(10_000, 0.92)).toBe(9_200);
    expect(convert(999, 1.0359)).toBe(1035); // 1034.9541 rounds up
  });

  it("handles a zero rate or amount", () => {
    expect(convert(0, 1.5)).toBe(0);
    expect(convert(10_000, 0)).toBe(0);
  });
});

describe("formatRateAge", () => {
  const now = Date.parse("2026-08-01T12:00:00Z");

  it("reports just now for sub-minute ages", () => {
    expect(formatRateAge(now - 10_000, now)).toBe("just now");
  });

  it("reports minutes, hours, and days as they cross thresholds", () => {
    expect(formatRateAge(now - 5 * 60_000, now)).toBe("5 mins ago");
    expect(formatRateAge(now - 60_000, now)).toBe("1 min ago");
    expect(formatRateAge(now - 3 * 3_600_000, now)).toBe("3 hours ago");
    expect(formatRateAge(now - 2 * 86_400_000, now)).toBe("2 days ago");
  });
});

describe("estimateInBase", () => {
  it("returns the amount unchanged when currencies already match", () => {
    expect(estimateInBase(5_000, "USD", "USD", undefined)).toBe(5_000);
  });

  it("returns null with no usable cached rate", () => {
    expect(estimateInBase(5_000, "EUR", "USD", undefined)).toBeNull();
    const unrelated: FxCache = { base: "GBP", quote: "JPY", rate: 190, fetchedAt: 0, manual: false };
    expect(estimateInBase(5_000, "EUR", "USD", unrelated)).toBeNull();
  });

  it("converts using a cache in the forward direction", () => {
    const cache: FxCache = { base: "EUR", quote: "USD", rate: 1.1, fetchedAt: 0, manual: true };
    expect(estimateInBase(10_000, "EUR", "USD", cache)).toBe(11_000);
  });

  it("converts using a cache in the reverse direction", () => {
    const cache: FxCache = { base: "USD", quote: "EUR", rate: 0.9, fetchedAt: 0, manual: true };
    // 100.00 EUR, cache says 1 USD = 0.9 EUR, so EUR -> USD is amount / 0.9.
    expect(estimateInBase(9_000, "EUR", "USD", cache)).toBe(10_000);
  });
});

describe("fetchRate", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns rate 1 without a network call when base equals quote", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const result = await fetchRate("USD", "USD");
    expect(result.rate).toBe(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("parses a successful response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ rates: { EUR: 0.92 } }),
      }),
    );
    const result = await fetchRate("USD", "EUR");
    expect(result.rate).toBe(0.92);
    expect(typeof result.fetchedAt).toBe("number");
  });

  it("throws on a non-ok response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    await expect(fetchRate("USD", "EUR")).rejects.toThrow();
  });

  it("throws when the response has no rate for the requested pair", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ rates: {} }) }),
    );
    await expect(fetchRate("USD", "EUR")).rejects.toThrow();
  });
});
