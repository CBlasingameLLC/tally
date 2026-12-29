import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Header } from "../components/Header";
import { DISCLAIMER_TEXT } from "../components/Disclaimer";
import { applyTheme, updateSettings, useSettings } from "../features/settings";
import { cancelAllNativeReminders, syncAllNativeReminders } from "../features/reminders/api";
import { downloadBackup, restoreBackup } from "../lib/export";
import {
  requestWebNotificationPermission,
  webNotificationPermission,
} from "../lib/platform";
import type { ThemePref } from "../db/models";

export const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "MXN", "INR"];

export function SettingsPage() {
  const settings = useSettings();
  const fileRef = useRef<HTMLInputElement>(null);
  const [notifyPerm, setNotifyPerm] = useState(webNotificationPermission());

  async function enableNotifications() {
    setNotifyPerm(await requestWebNotificationPermission());
  }

  async function setTheme(theme: ThemePref) {
    applyTheme(theme);
    await updateSettings({ theme });
  }

  async function onImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (
      !confirm(
        "Restoring will replace ALL current data with the backup's contents. Continue?",
      )
    ) {
      e.target.value = "";
      return;
    }
    try {
      const text = await file.text();
      await cancelAllNativeReminders();
      try {
        await restoreBackup(text);
      } finally {
        // Also after a failed restore, to put the old reminders back.
        await syncAllNativeReminders();
      }
      alert("Backup restored.");
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not restore backup.");
    } finally {
      e.target.value = "";
    }
  }

  return (
    <div className="app">
      <Header title="Settings" back />
      <main className="app-main">
        <section className="card">
          <div className="section-title">Appearance</div>
          <div className="segmented">
            {(["system", "light", "dark"] as ThemePref[]).map((t) => (
              <button
                key={t}
                className={settings?.theme === t ? "active" : ""}
                onClick={() => setTheme(t)}
              >
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="section-title">Default currency</div>
          <div className="field">
            <select
              value={settings?.defaultCurrency ?? "USD"}
              onChange={(e) =>
                updateSettings({ defaultCurrency: e.target.value })
              }
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <p className="muted" style={{ marginBottom: 0 }}>
            Individual debts can use a different currency — set that when you
            add one. Balances never blend currencies together.
          </p>
          <Link className="btn block" to="/currency" style={{ marginTop: 10 }}>
            Currency calculator
          </Link>
        </section>

        <section className="card">
          <div className="section-title">Reminders</div>
          <p className="muted" style={{ marginTop: 0 }}>
            Due reminders always show up inside the app. Turn on device
            notifications to also get a heads-up when you open Tally.
          </p>
          {notifyPerm === "granted" && (
            <p className="muted" style={{ margin: 0 }}>
              ✓ Notifications are on for this device.
            </p>
          )}
          {notifyPerm === "default" && (
            <button className="btn block" onClick={enableNotifications}>
              Turn on notifications
            </button>
          )}
          {notifyPerm === "denied" && (
            <p className="muted" style={{ margin: 0 }}>
              Notifications are blocked. Enable them for this site in your
              browser settings to use them.
            </p>
          )}
          {notifyPerm === "unsupported" && (
            <p className="muted" style={{ margin: 0 }}>
              This browser doesn&apos;t support notifications. Reminders still
              appear in the app.
            </p>
          )}
        </section>

        <section className="card">
          <div className="section-title">Backup &amp; restore</div>
          <p className="muted" style={{ marginTop: 0 }}>
            Your data lives only on this device. Export a backup to keep it safe
            or move to a new phone.
          </p>
          <button
            className="btn primary block"
            onClick={() => downloadBackup()}
            style={{ marginBottom: 10 }}
          >
            Export backup (.json)
          </button>
          <button
            className="btn block"
            onClick={() => fileRef.current?.click()}
          >
            Restore from backup
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={onImportFile}
          />
        </section>

        <section className="card">
          <div className="section-title">About</div>
          <p className="disclaimer" style={{ background: "transparent", padding: 0 }}>
            {DISCLAIMER_TEXT}
          </p>
        </section>
      </main>
    </div>
  );
}
