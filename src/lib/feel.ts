// How the app feels under a thumb: every touch gets a sound and a buzz that
// belong together. The sounds are real recordings (public/sounds/CREDITS.md).
//
// Most of it needs no code: `startFeel` listens for taps on anything that looks
// like a button. Call `feel()` yourself only for things that happen, like a deal
// being struck, and use `data-feel` to change or silence one control.

/** Each one is public/sounds/<name>.wav, and the buzz that goes with it. */
export const FEELS = {
  tap: "light",
  select: "selection",
  open: "soft",
  close: undefined,
  send: "medium",
  deal: "success",
  paid: "success",
  trash: "rigid",
  nope: "error",
  unlock: "success",
} as const;

export type Feel = keyof typeof FEELS;
export type Buzz = NonNullable<(typeof FEELS)[Feel]>;

/** What Android browsers can do. Safari can't buzz; the iPhone app can. */
const VIBRATE: Record<Buzz, number | number[]> = {
  selection: 6,
  light: 8,
  soft: 8,
  medium: 14,
  rigid: 16,
  success: [14, 60, 22],
  error: [18, 50, 18],
};

let sounds = true;
let buzzes = true;

/** Follow Settings, where both are on until turned off. */
export function setFeel(on: { sounds?: boolean; buzzes?: boolean }): void {
  sounds = on.sounds ?? true;
  buzzes = on.buzzes ?? true;
}

type Player = (sound: Feel | undefined, buzz: Buzz | undefined) => void;
let player: Player | undefined;

/** Let the phone do it, where it can: a real buzz, and sounds with no delay. */
export function setFeelPlayer(p: Player | undefined): void {
  player = p;
}

let context: AudioContext | undefined;
const loaded = new Map<Feel, Promise<AudioBuffer>>();

function load(name: Feel): Promise<AudioBuffer> {
  let buffer = loaded.get(name);
  if (!buffer) {
    buffer = fetch(`${import.meta.env.BASE_URL}sounds/${name}.wav`)
      .then((r) => r.arrayBuffer())
      .then((data) => context!.decodeAudioData(data));
    // Offline before it was ever saved: try again next time.
    buffer.catch(() => loaded.delete(name));
    loaded.set(name, buffer);
  }
  return buffer;
}

async function playOnWeb(name: Feel): Promise<void> {
  if (typeof AudioContext === "undefined") return;
  if (!context) {
    context = new AudioContext();
    for (const each of Object.keys(FEELS) as Feel[]) load(each).catch(() => {});
  }
  const asked = performance.now();
  if (context.state !== "running") await context.resume();
  const buffer = await load(name);
  // A sound that's late is worse than none.
  if (performance.now() - asked > 250) return;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
}

export function feel(name: Feel): void {
  const buzz = buzzes ? FEELS[name] : undefined;
  const sound = sounds ? name : undefined;
  if (!buzz && !sound) return;
  if (player) {
    player(sound, buzz);
    return;
  }
  if (sound) playOnWeb(sound).catch(() => {});
  // Browsers refuse, and complain, before the first real touch.
  if (buzz && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(VIBRATE[buzz]);
}

const PRESSABLE = "button, a[href], summary, select, input[type=checkbox]";
const SELECTABLE = ".segmented button, .chip, .pick, .check, .swatch, summary, input[type=checkbox]";

/** Taps answer by themselves, everywhere, from here on. */
export function startFeel(): void {
  // Without a touch listener somewhere, iOS never shows :active at all.
  document.addEventListener("touchstart", () => {}, { passive: true });
  document.addEventListener(
    "click",
    (e) => {
      const target = e.target instanceof Element ? e.target.closest(PRESSABLE) : null;
      if (!target || target.matches(":disabled")) return;
      const asked = target.closest<HTMLElement>("[data-feel]")?.dataset.feel;
      if (asked === "none") return;
      feel(asked && asked in FEELS ? (asked as Feel) : target.matches(SELECTABLE) ? "select" : "tap");
    },
    // Before React's own handlers, so a tap comes before what it causes.
    true,
  );
}

/** Whether things should move. Everything animated from code asks first; the
 *  stylesheet answers for itself. */
export function motionOk(): boolean {
  return !(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
}
