import { describe, expect, it } from "vitest";
import { expenseIcon, QUICK_KINDS } from "../src/lib/expenseKind";

describe("expense icons", () => {
  it("knows the things people split", () => {
    expect(expenseIcon("Uber to the airport")).toBe("car");
    expect(expenseIcon("AIRBNB")).toBe("bed");
    expect(expenseIcon("Dinner at Torchy's")).toBe("food");
    expect(expenseIcon("Bar tab")).toBe("beer");
    expect(expenseIcon("Barbecue")).toBe("food");
    expect(expenseIcon("Gas station snacks")).toBe("gas");
    expect(expenseIcon("H-E-B run")).toBe("cart");
    expect(expenseIcon("December rent")).toBe("house");
  });

  it("doesn't find words inside other words", () => {
    expect(expenseIcon("Carmen's thing")).toBe("receipt");
    expect(expenseIcon("Las Vegas")).toBe("receipt");
    expect(expenseIcon("")).toBe("receipt");
  });

  it("gives every button its own picture, by name or by what's suggested", () => {
    for (const { icon, label } of QUICK_KINDS) expect(expenseIcon(label)).toBe(icon);
  });
});
