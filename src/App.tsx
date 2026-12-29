import { useEffect } from "react";
import { Route, Routes } from "react-router-dom";
import { Home } from "./pages/Home";
import { PersonPage } from "./pages/PersonPage";
import { DebtPage } from "./pages/DebtPage";
import { TripsPage } from "./pages/TripsPage";
import { TripDetailPage } from "./pages/TripDetailPage";
import { StatsPage } from "./pages/StatsPage";
import { CurrencyPage } from "./pages/CurrencyPage";
import { SettingsPage } from "./pages/SettingsPage";
import { Modal } from "./components/Modal";
import { DISCLAIMER_TEXT } from "./components/Disclaimer";
import {
  applyTheme,
  ensureSettings,
  updateSettings,
  useSettings,
} from "./features/settings";
import { dueReminders } from "./features/reminders/api";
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
  }, []);

  useEffect(() => {
    if (settings) applyTheme(settings.theme);
  }, [settings?.theme]);

  // On open, nudge the user about anything due — but only if they've opted into
  // notifications. Reminders always appear in-app regardless (see Home).
  useEffect(() => {
    if (webNotificationPermission() !== "granted") return;
    dueReminders().then((due) => {
      if (due.length === 0) return;
      showWebNotification(
        "Tally",
        due.length === 1
          ? "You have a payment reminder due."
          : `You have ${due.length} payment reminders due.`,
      );
    });
  }, []);

  // First-run gate: acknowledge the "not a lender / not advice" notice once.
  const needsAck = settings != null && settings.disclaimerAckAt == null;

  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/person/:id" element={<PersonPage />} />
        <Route path="/debt/:id" element={<DebtPage />} />
        <Route path="/groups" element={<TripsPage />} />
        <Route path="/group/:id" element={<TripDetailPage />} />
        <Route path="/stats" element={<StatsPage />} />
        <Route path="/currency" element={<CurrencyPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>

      {needsAck && (
        <Modal title="Welcome to Tally" onClose={() => {}}>
          <p className="muted" style={{ marginTop: 0 }}>
            {DISCLAIMER_TEXT}
          </p>
          <p className="muted">
            Everything you enter stays on this device. Nothing is uploaded.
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
