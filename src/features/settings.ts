import { useLiveQuery } from "dexie-react-hooks";
import { db, getSettings, updateSettings } from "../db/db";
import type { Settings } from "../db/models";

/**
 * Live settings row. This is a READ-ONLY query — writing inside a Dexie
 * live query runs in a read transaction and throws ReadOnlyError. The row is
 * seeded once at startup via `ensureSettings()`; until then this returns
 * undefined and consumers fall back to defaults.
 */
export function useSettings(): Settings | undefined {
  return useLiveQuery(() => db.settings.get(1));
}

/** Seed the settings row with defaults if it doesn't exist yet. Call at startup. */
export function ensureSettings(): Promise<Settings> {
  return getSettings();
}

export { updateSettings };

/** Apply the theme preference to the document root. */
export function applyTheme(theme: Settings["theme"]): void {
  const root = document.documentElement;
  if (theme === "system") {
    root.removeAttribute("data-theme");
  } else {
    root.setAttribute("data-theme", theme);
  }
}
