import { describe, expect, it } from "vitest";
import { PALETTES } from "../src/lib/palettes";

const INK = "#141a3a";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

describe.each(PALETTES)("the $name palette", (p) => {
  // 4.5 is what WCAG AA asks of ordinary text.
  it.each([
    ["white on my color", "#ffffff", p.me],
    ["ink on their color", INK, p.them],
    ["ink on the ground", INK, p.go],
    ["my color as words", p.me, "#eceff8"],
    ["their color as words", p.themText, "#eceff8"],
    ["my color as words at night", p.meTint, "#252c61"],
    ["their color as words at night", p.themLit, "#252c61"],
  ])("keeps %s readable", (_, words, behind) => {
    expect(contrast(words, behind)).toBeGreaterThanOrEqual(4.5);
  });
});
