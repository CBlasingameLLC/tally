import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Header } from "../components/Header";
import { DISCLAIMER_TEXT } from "../components/Disclaimer";
import {
  HandlesFields,
  parseHandlesDraft,
  toHandlesDraft,
} from "../components/HandlesFields";
import { saveMyName } from "../features/identity";
import { applyTheme, updateSettings, useSettings } from "../features/settings";
import { cancelAllNativeReminders, syncAllNativeReminders } from "../features/reminders/api";
import { useUnlock } from "../features/unlock";
import { APP_NAME, UNLOCK_NAME } from "../lib/brand";
import { CURRENCIES } from "../lib/currency";
import { downloadBackup, restoreBackup } from "../lib/export";
import { sitePage } from "../lib/shareLink";
import {
  isNativePlatform,
  requestWebNotificationPermission,
  webNotificationPermission,
} from "../lib/platform";
import type { Settings, ThemePref } from "../db/models";
import { PalettePicker } from "../components/PalettePicker";
import { Switch } from "../components/Switch";
import { wearIcon } from "../lib/palettes";
import { Segmented } from "../components/Segmented";

export function SettingsPage() {
  const settings = useSettings();
  const { owned } = useUnlock();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [notifyPerm, setNotifyPerm] = useState(webNotificationPermission());

  async function enableNotifications() {
    setNotifyPerm(await requestWebNotificationPermission());
  }

  function pickPalette(palette: string) {
    if (!owned) {
      if (palette !== "classic") navigate("/unlock");
      return;
    }
    void updateSettings({ palette });
    if (settings?.matchIcon) void wearIcon(palette);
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
          <Segmented
            label="Light or dark"
            value={settings?.theme}
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            onChange={setTheme}
          />
          <div style={{ marginTop: 14 }}>
            <PalettePicker
              value={owned ? (settings?.palette ?? "classic") : "classic"}
              locked={!owned}
              onPick={pickPalette}
            />
          </div>
          {owned && isNativePlatform() && (
            <Switch
              label="Matching app icon"
              on={settings?.matchIcon ?? false}
              onChange={(matchIcon) => {
                void updateSettings({ matchIcon });
                void wearIcon(matchIcon ? settings?.palette : undefined);
              }}
            />
          )}
          {!owned && (
            <Link className="btn block" to="/unlock" style={{ marginTop: 14 }}>
              {UNLOCK_NAME}
            </Link>
          )}
        </section>

        <section className="card">
          <div className="section-title">Sound and touch</div>
          <Switch
            label="Sounds"
            hint="Quiet when your phone's on silent"
            on={settings?.sounds ?? true}
            onChange={(sounds) => updateSettings({ sounds })}
          />
          <Switch
            label="Vibration"
            on={settings?.buzzes ?? true}
            onChange={(buzzes) => updateSettings({ buzzes })}
          />
        </section>

        {isNativePlatform() && (
          <section className="card">
            <div className="section-title">Widgets</div>
            <Switch
              label="Amounts on the Lock Screen"
              hint="Off, it says who but not how much"
              on={settings?.lockAmounts ?? false}
              onChange={(lockAmounts) => updateSettings({ lockAmounts })}
            />
            <p className="hint" style={{ marginTop: 10 }}>
              To add one, hold down an empty spot on your Home Screen, tap Edit, then Add Widget.
              They wear your colors.
            </p>
          </section>
        )}

        {settings && <AboutYouCard settings={settings} />}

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
            Due reminders always show up inside the app.
            {!isNativePlatform() &&
              ` Turn on device notifications to also get a heads-up when you open ${APP_NAME}.`}
          </p>
          {isNativePlatform() && (
            <p className="muted" style={{ margin: 0 }}>
              They also buzz this phone at 9am on the day, even with the app closed.
            </p>
          )}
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
          {notifyPerm === "unsupported" && !isNativePlatform() && (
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
          <p className="hint" style={{ marginTop: 12 }}>
            Handshake and sticker art adapted from{" "}
            <a href="https://github.com/jdecked/twemoji" target="_blank" rel="noreferrer">
              Twemoji
            </a>{" "}
            by Twitter and contributors, used under{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
              CC BY 4.0
            </a>
            , recolored and redrawn. Icons by Phosphor (MIT). Type: Rubik (OFL). Sounds are real
            recordings from freesound.org, given to the public domain by effectator,
            SilverDubloons, el_boss, MTJohnson, anvil278, chancelombardo, Joma86, drooler, Mrguff
            and KenRT.
          </p>
          <p className="hint" style={{ marginTop: 12 }}>
            <a href={sitePage("privacy.html")} target="_blank" rel="noreferrer">
              Privacy
            </a>
            {" · "}
            <a href={sitePage("support.html")} target="_blank" rel="noreferrer">
              Help
            </a>
          </p>
        </section>
      </main>
    </div>
  );
}

/** Your name on links you send, and where friends can pay you. */
function AboutYouCard({ settings }: { settings: Settings }) {
  const [name, setName] = useState(settings.myName ?? "");
  const [draft, setDraft] = useState(() => toHandlesDraft(settings.myHandles));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    const parsed = parseHandlesDraft(draft);
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }
    setError("");
    if (name.trim()) await saveMyName(name);
    await updateSettings({ myHandles: parsed.handles });
    setSaved(true);
  }

  return (
    <form className="card" onSubmit={save}>
      <div className="section-title">You</div>
      <div className="field">
        <label htmlFor="settings-name">Name</label>
        <input
          id="settings-name"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="What friends call you"
        />
      </div>
      <HandlesFields draft={draft} onChange={setDraft} />
      <p className="hint" style={{ marginBottom: 12 }}>
        Added to your nudges so friends can pay you in one tap. Kept on this device until you
        send one.
      </p>
      {error && <p className="error" style={{ marginBottom: 12 }}>{error}</p>}
      <button className="btn block">{saved ? "Saved ✓" : "Save"}</button>
    </form>
  );
}
