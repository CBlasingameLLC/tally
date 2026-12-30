import { describe, expect, it } from "vitest";
import { parseRatePercent } from "../src/lib/format";

describe("parseRatePercent", () => {
  it("turns a typed percentage into a decimal rate", () => {
    expect(parseRatePercent("5")).toEqual({ rate: 0.05 });
    expect(parseRatePercent(" 7.5 % ")).toEqual({ rate: 0.075 });
    expect(parseRatePercent("36")).toEqual({ rate: 0.36 });
  });

  it("rejects missing, invalid, zero, and too-high rates", () => {
    for (const input of ["", "abc", "0", "-3", "37", "1000"]) {
      expect(parseRatePercent(input)).toHaveProperty("error");
    }
  });
});
