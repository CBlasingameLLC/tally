// The colors people can choose from. Whatever the palette, the rule holds: one
// color is always me, one is always them, and the third moves things along.
// The classic one is the stylesheet's own; the rest replace its nine variables.

import { nativeExtras } from "./platform";

export interface Palette {
  id: string;
  name: string;
  /** Behind white words, and words itself on white. */
  me: string;
  meDeep: string;
  meLit: string;
  /** My color as words at night. */
  meTint: string;
  /** Behind ink words. */
  them: string;
  themDeep: string;
  /** Their color as words at night. */
  themLit: string;
  /** Their color as words by day. */
  themText: string;
  /** Behind ink words. */
  go: string;
}

export const PALETTES: readonly Palette[] = [
  {
    id: "classic",
    name: "Spitshake",
    me: "#2340e0",
    meDeep: "#1328a0",
    meLit: "#5f78ff",
    meTint: "#a3b3ff",
    them: "#ff7a3d",
    themDeep: "#d9531a",
    themLit: "#ffa476",
    themText: "#b8420f",
    go: "#d9f24b",
  },
  {
    id: "diner",
    name: "Diner",
    me: "#b5122b",
    meDeep: "#7d0a1c",
    meLit: "#e8566b",
    meTint: "#ffa3b0",
    them: "#ffc93c",
    themDeep: "#d99a00",
    themLit: "#ffe08a",
    themText: "#7a5600",
    go: "#b8f2e0",
  },
  {
    id: "poolhall",
    name: "Pool Hall",
    me: "#0a6b4a",
    meDeep: "#064a33",
    meLit: "#3fae86",
    meTint: "#8fe0c0",
    them: "#8cc7ff",
    themDeep: "#4a90d9",
    themLit: "#c3e2ff",
    themText: "#1d5c99",
    go: "#ffdf6b",
  },
  {
    id: "slushie",
    name: "Slushie",
    me: "#6a1fd0",
    meDeep: "#47109a",
    meLit: "#9a63ee",
    meTint: "#cdb0ff",
    them: "#ff6fa8",
    themDeep: "#d93c7c",
    themLit: "#ffa8ca",
    themText: "#b01556",
    go: "#7df0ff",
  },
  {
    id: "roadtrip",
    name: "Road Trip",
    me: "#0f5f7f",
    meDeep: "#09435a",
    meLit: "#4698b8",
    meTint: "#8ed3ee",
    them: "#ffb25c",
    themDeep: "#d98320",
    themLit: "#ffd09a",
    themText: "#8a4b00",
    go: "#f7c9d4",
  },
];

const VARIABLES = {
  "--me": "me",
  "--me-deep": "meDeep",
  "--me-lit": "meLit",
  "--me-tint": "meTint",
  "--them": "them",
  "--them-deep": "themDeep",
  "--them-lit": "themLit",
  "--them-text": "themText",
  "--go": "go",
} as const satisfies Record<string, keyof Palette>;

/** Paint the app. Anything unknown, or nothing, is the classic palette. */
export function applyPalette(id: string | undefined): void {
  const { style } = document.documentElement;
  const palette = PALETTES.find((p) => p.id === id && p.id !== "classic");
  for (const [variable, key] of Object.entries(VARIABLES)) {
    if (palette) style.setProperty(variable, palette[key]);
    else style.removeProperty(variable);
  }
}

/** Wear the home screen icon that goes with a palette, or the usual one. The
 *  names are the icon sets in the Xcode project (a test checks). */
export async function wearIcon(id: string | undefined): Promise<void> {
  await nativeExtras()?.setIcon(iconName(id));
}

export function iconName(id: string | undefined): string | undefined {
  const palette = PALETTES.find((p) => p.id === id && p.id !== "classic");
  return palette && `Icon${palette.name.replace(" ", "")}`;
}
