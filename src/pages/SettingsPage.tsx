import { useRef } from "react";
import { Header } from "../components/Header";
import { DISCLAIMER_TEXT } from "../components/Disclaimer";
import { applyTheme, updateSettings, useSettings } from "../features/settings";
import { downloadBackup, restoreBackup } from "../lib/export";
import type { ThemePref } from "../db/models";

const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "MXN", "INR"];

export function SettingsPage() {
  const settings = useSettings();
  const fileRef = useRef<HTMLInputElement>(null);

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
      await restoreBackup(text);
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
