import { describe, expect, it } from "vitest";
import { tugShare } from "../src/lib/tug";

describe("tugShare", () => {
  it("is even at zero and leans toward whoever is owed", () => {
    expect(tugShare(0)).toBe(0.5);
    expect(tugShare(2_000)).toBeGreaterThan(0.5);
    expect(tugShare(-2_000)).toBeLessThan(0.5);
    expect(tugShare(10_000)).toBeGreaterThan(tugShare(2_000));
  });
  it("always leaves both sides showing", () => {
    expect(tugShare(100_000_000)).toBeLessThanOrEqual(0.8);
    expect(tugShare(-100_000_000)).toBeGreaterThanOrEqual(0.2);
  });
});
