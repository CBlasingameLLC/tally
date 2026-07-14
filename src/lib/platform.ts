// Platform detection + capability shims.
//
// Tally runs as a plain web PWA today. When it is wrapped with Capacitor (the
// store phase), a global `Capacitor` object appears on `window`. We feature-
// detect it here rather than importing @capacitor/core so the web build carries
// no native dependency. Native-only features (camera OCR, local notifications)
// check these helpers and fall back gracefully on the web.

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function cap(): CapacitorGlobal | undefined {
  return (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
}

export function isNativePlatform(): boolean {
  const c = cap();
  return !!(c && typeof c.isNativePlatform === "function" && c.isNativePlatform());
}

export function getPlatform(): "ios" | "android" | "web" {
  const c = cap();
  const p = c && typeof c.getPlatform === "function" ? c.getPlatform() : "web";
  return p === "ios" || p === "android" ? p : "web";
}

/** True when the browser can raise Web Notifications (web reminder fallback). */
export function supportsWebNotifications(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

/** True when the device exposes a camera capture path we can use on the web. */
export function supportsWebCameraCapture(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === "function"
  );
}
