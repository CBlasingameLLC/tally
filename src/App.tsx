import { useEffect } from "react";
import { Route, useLocation } from "react-router-dom";
import { Pages } from "./components/Pages";
import { Home } from "./pages/Home";
import { PersonPage } from "./pages/PersonPage";
import { DebtPage } from "./pages/DebtPage";
import { TripsPage } from "./pages/TripsPage";
import { TripDetailPage } from "./pages/TripDetailPage";
import { StatsPage } from "./pages/StatsPage";
import { CurrencyPage } from "./pages/CurrencyPage";
import { SettingsPage } from "./pages/SettingsPage";
import { DealPage } from "./pages/DealPage";
import { NewDealPage } from "./pages/NewDealPage";
import { OpenPage } from "./pages/OpenPage";
import { ScanPage } from "./pages/ScanPage";
import { SplitPage } from "./pages/SplitPage";
import { Modal } from "./components/Modal";
import { OnItsWay } from "./components/OnItsWay";
import { APP_NAME } from "./lib/brand";
import { DISCLAIMER_TEXT } from "./components/Disclaimer";
import {
  applyTheme,
  ensureSettings,
  updateSettings,
  useSettings,
} from "./features/settings";
import { seenAt } from "./features/mail";
import { useUnlock } from "./features/unlock";
import { UnlockPage } from "./pages/UnlockPage";
import { setFeel } from "./lib/feel";
import { applyPalette } from "./lib/palettes";
import { dueReminders } from "./features/reminders/api";
import { postDueRepeats } from "./features/repeats/api";
import {
  requestPersistentStorage,
  showWebNotification,
  webNotificationPermission,
} from "./lib/platform";

export default function App() {
  const settings = useSettings();

  // Seed the settings row once (a write — must live outside the live query).
  useEffect(() => {
    ensureSettings();
    requestPersistentStorage();
    // Rent and the like go on the tab the first time the app is seen on or
    // after the day, whether it was opened fresh or was already running.
    const catchUp = () => {
      if (document.visibilityState === "visible") void postDueRepeats();
    };
    catchUp();
    document.addEventListener("visibilitychange", catchUp);
    return () => document.removeEventListener("visibilitychange", catchUp);
  }, []);

  useEffect(() => {
    if (settings) applyTheme(settings.theme);
  }, [settings?.theme]);

  const { owned } = useUnlock();
  const palette = owned ? settings?.palette : undefined;
  useEffect(() => applyPalette(palette), [palette]);

  useEffect(() => {
    setFeel({ sounds: settings?.sounds, buzzes: settings?.buzzes });
  }, [settings?.sounds, settings?.buzzes]);

  // On open, nudge the user about anything due — but only if they've opted into
  // notifications. Reminders always appear in-app regardless (see Home).
  useEffect(() => {
    if (webNotificationPermission() !== "granted") return;
    dueReminders().then((due) => {
      if (due.length === 0) return;
      showWebNotification(
        APP_NAME,
        due.length === 1
          ? "You have a payment reminder due."
          : `You have ${due.length} payment reminders due.`,
      );
    });
  }, []);

  // First-run gate: acknowledge the "not a lender / not advice" notice once.
  // Not on a link from a friend: they may only be here to pick their tacos.
  const { pathname } = useLocation();
  const openingLink = pathname.startsWith("/open/");
  const needsAck = settings != null && settings.disclaimerAckAt == null && !openingLink;

  useEffect(() => void seenAt(pathname), [pathname]);

  return (
    <>
      <Pages>
        <Route path="/" element={<Home />} />
        <Route path="/person/:id" element={<PersonPage />} />
        <Route path="/debt/:id" element={<DebtPage />} />
        <Route path="/groups" element={<TripsPage />} />
        <Route path="/group/:id" element={<TripDetailPage />} />
        <Route path="/stats" element={<StatsPage />} />
        <Route path="/unlock" element={<UnlockPage />} />
        <Route path="/currency" element={<CurrencyPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/deal/new" element={<NewDealPage />} />
        <Route path="/deal/:id" element={<DealPage />} />
        <Route path="/split/:id" element={<SplitPage />} />
        <Route path="/scan" element={<ScanPage />} />
        <Route path="/open/:code" element={<OpenPage />} />
      </Pages>
      <OnItsWay />

      {needsAck && (
        <Modal title={`Welcome to ${APP_NAME}`}>
          <p className="muted" style={{ marginTop: 0 }}>
            {DISCLAIMER_TEXT}
          </p>
          <p className="muted">
            Everything you enter stays on this device. The only things that leave
            are the ones you send to a friend.
          </p>
          <button
            className="btn primary block"
            onClick={() => updateSettings({ disclaimerAckAt: Date.now() })}
          >
            Got it — let's start
          </button>
        </Modal>
      )}
    </>
  );
}
