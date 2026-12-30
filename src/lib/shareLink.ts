import { APP_NAME } from "./brand";
import { encodeMessage, type ShareMessage } from "./messages";
import { isNativePlatform } from "./platform";

/** Where the web version lives, for links opened by people without the app.
 *  Set VITE_SHARE_URL at build time; required for native builds, whose own
 *  address (capacitor://localhost) means nothing on another phone. */
const CONFIGURED_BASE = import.meta.env.VITE_SHARE_URL as string | undefined;

function baseUrl(): string | undefined {
  if (CONFIGURED_BASE) return CONFIGURED_BASE.replace(/[/#]+$/, "");
  if (isNativePlatform()) return undefined;
  return (location.origin + location.pathname).replace(/\/+$/, "");
}

/** The line of text that carries a message: a link when there's a web address
 *  to point at, otherwise a code to paste into the app. */
export function shareLine(message: ShareMessage): string {
  const encoded = encodeMessage(message);
  const base = baseUrl();
  return base ? `${base}/#/open/${encoded}` : `Copy this into ${APP_NAME}: ${encoded}`;
}

/** A page of the website (public/), for the few things that live there. */
export function sitePage(file: string): string | undefined {
  const base = baseUrl();
  return base && `${base}/${file}`;
}
