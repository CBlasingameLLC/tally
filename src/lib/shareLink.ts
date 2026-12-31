import { APP_NAME, APP_STORE_ID } from "./brand";
import { linkCard } from "./linkCards";
import { encodeMessage, type ShareMessage } from "./messages";
import { isNativePlatform } from "./platform";

/** Where the web version lives, for links opened by people without the app.
 *  Set VITE_SHARE_URL at build time; required for native builds, whose own
 *  address (capacitor://localhost) means nothing on another phone. */
const CONFIGURED_BASE = import.meta.env.VITE_SHARE_URL as string | undefined;

function baseUrl(): string | undefined {
  if (CONFIGURED_BASE) return CONFIGURED_BASE.replace(/[/#]+$/, "");
  if (isNativePlatform()) return undefined;
  return (location.origin + import.meta.env.BASE_URL).replace(/\/+$/, "");
}

/** A link that carries a message, when there's a web address to point at. */
export function shareLink(message: ShareMessage): string | undefined {
  const base = baseUrl();
  return base && `${base}/${linkCard(message)}#/open/${encodeMessage(message)}`;
}

/** The line of text that carries a message: a link, or without an address, a
 *  code to paste into the app. */
export function shareLine(message: ShareMessage): string {
  return shareLink(message) ?? `Copy this into ${APP_NAME}: ${encodeMessage(message)}`;
}

/** A page of the website (public/), for the few things that live there. */
export function sitePage(file: string): string | undefined {
  const base = baseUrl();
  return base && `${base}/${file}`;
}

export const appStorePage = (): string | undefined =>
  APP_STORE_ID && `https://apps.apple.com/app/id${APP_STORE_ID}`;
