import { useCallback, useEffect, useState } from "react";
import { Header } from "../components/Header";
import { Hero, toneClass } from "../components/Hero";
import { PalettePicker } from "../components/PalettePicker";
import { updateSettings, useSettings } from "../features/settings";
import { useUnlock } from "../features/unlock";
import { APP_NAME, UNLOCK_NAME } from "../lib/brand";
import { feel } from "../lib/feel";
import { applyPalette, wearIcon } from "../lib/palettes";
import { isNativePlatform, nativeExtras } from "../lib/platform";

const STICKERS = Object.values(
  import.meta.glob<string>("../assets/stickers/*.webp", { eager: true, import: "default" }),
);

/** What The Full Shake is, what it costs, and the button. */
export function UnlockPage() {
  const settings = useSettings();
  const { owned, price } = useUnlock();
  const saved = (owned && settings?.palette) || "classic";
  const [trying, setTrying] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const shop = nativeExtras()?.shop;

  // No price means the App Store didn't answer, and there's nothing to press
  // until it does.
  const [unreachable, setUnreachable] = useState(false);
  const askPrice = useCallback(async () => {
    setUnreachable(false);
    const answered = await shop?.refresh().catch(() => false);
    setUnreachable(answered === false);
  }, [shop]);
  useEffect(() => {
    void askPrice();
    window.addEventListener("online", askPrice);
    return () => window.removeEventListener("online", askPrice);
  }, [askPrice]);

  // Try a palette on for as long as this page is open.
  useEffect(() => {
    if (!trying) return;
    applyPalette(trying);
    return () => applyPalette(saved);
  }, [trying, saved]);

  function pick(id: string) {
    if (!owned) {
      setTrying(id);
      return;
    }
    void updateSettings({ palette: id });
    if (settings?.matchIcon) void wearIcon(id);
  }

  async function ask(work: () => Promise<string>) {
    setBusy(true);
    setSaid("");
    try {
      setSaid(await work());
    } catch (err) {
      setSaid(err instanceof Error ? err.message : "The App Store didn't answer. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const buy = () =>
    ask(async () => {
      const result = await shop!.buy();
      if (result === "pending") {
        return "Waiting for approval. It unlocks by itself when that comes through.";
      }
      if (result === "bought") {
        feel("unlock");
        // Whatever they had on when they bought it is what they wanted.
        if (trying) await updateSettings({ palette: trying });
      }
      return "";
    });

  const restore = () =>
    ask(async () =>
      (await shop!.restore()) ? "" : "There's no purchase to bring back on this Apple Account.",
    );

  return (
    <div className={toneClass("go")}>
      <Header title={APP_NAME} back />
      <main className="app-main">
        <Hero
          net={owned ? "It's yours" : UNLOCK_NAME}
          sub={
            owned
              ? `Thanks for getting ${UNLOCK_NAME}.`
              : "Pay once, keep it. No subscription."
          }
        />

        <section className="card">
          <div className="section-title">Five sets of colors</div>
          <PalettePicker value={trying ?? saved} locked={false} onPick={pick} />
          <p className="hint" style={{ marginTop: 12 }}>
            {owned
              ? "Tap to switch. The matching app icon is in Settings."
              : "Tap to try them on. Each has an app icon to match."}
          </p>
        </section>

        <section className="card">
          <div className="section-title">The pettiest stickers</div>
          <div className="sticker-shelf">
            {STICKERS.map((src) => (
              <img key={src} src={src} alt="" width={76} height={76} />
            ))}
          </div>
          <p className="hint" style={{ marginTop: 12 }}>
            Eight more for Messages, on top of the 22 that are free.
          </p>
        </section>

        <section className="card">
          <div className="section-title">Hall of fame</div>
          <p className="hint">
            Who pays up quickest, your best haggle, your oldest tab, and a chart of the whole
            history.
          </p>
        </section>

        {!owned && (
          <div className="stack">
            {shop ? (
              <>
                <button
                  className="btn primary big block"
                  data-feel="tap"
                  disabled={busy || (!price && !unreachable)}
                  onClick={price ? buy : askPrice}
                >
                  {price ? `Get it for ${price}` : unreachable ? "Try again" : "Asking the App Store…"}
                </button>
                {!price && unreachable && (
                  <p role="status">Couldn't reach the App Store. Check your connection.</p>
                )}
                <button className="btn ghost" disabled={busy} onClick={restore}>
                  Restore purchase
                </button>
              </>
            ) : (
              !isNativePlatform() && (
                <p className="hint">You can get {UNLOCK_NAME} in the iPhone app.</p>
              )
            )}
            {said && <p role="status">{said}</p>}
            <p className="hint">
              Tabs, deals, splitting, reminders, iMessage and backups are free and stay free.
              Extras added to {UNLOCK_NAME} later come with it.
            </p>
          </div>
        )}
        {owned && said && <p role="status">{said}</p>}
      </main>
    </div>
  );
}
