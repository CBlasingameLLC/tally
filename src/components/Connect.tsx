import { useEffect, useState } from "react";
import type { Person } from "../db/models";
import {
  block,
  canConnect,
  disconnect,
  inviteMessage,
  isConnected,
  makeInvite,
  unblock,
} from "../features/mail";
import { stepAwayFrom, stepOutPlan } from "../features/trips/shared";
import { APP_NAME, SUPPORT_EMAIL } from "../lib/brand";
import { nativeExtras } from "../lib/platform";
import { firstName } from "../lib/who";
import { Modal } from "./Modal";
import { ShareSheet } from "./ShareSheet";

/** Makes the invite and opens the sheet that sends it. */
export function useInvite(person: Person) {
  const [inviting, setInviting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = firstName(person.name);

  async function invite() {
    setBusy(true);
    setError("");
    try {
      await makeInvite(person);
      setInviting(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "iCloud didn't answer. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const sheet = inviting && person.invite && (
    <ShareSheet
      title={`Invite ${name}`}
      hint={`It works once, for whoever opens it first, so send it to ${name} and not a group.`}
      text={`${name}, let's keep our tab on ${APP_NAME}. Tap to connect:`}
      message={(me) => inviteMessage(person, me)}
      onSent={() => void nativeExtras()?.mail.askForAlerts()}
      onClose={() => setInviting(false)}
    />
  );
  return { invite, busy, error, sheet };
}

/** On a friend's page until we're connected: skip the links from here on. */
export function ConnectCard({ person }: { person: Person }) {
  const { invite, busy, error, sheet } = useInvite(person);
  const name = firstName(person.name);
  if (!canConnect() || isConnected(person)) return null;

  if (person.blocked) {
    return (
      <section className="card connect">
        <p>You blocked {name}. Nothing they send opens here.</p>
        <button className="btn block" onClick={() => unblock(person.id!)}>
          Unblock {name}
        </button>
      </section>
    );
  }

  return (
    <section className="card connect">
      <h2>{person.invite ? `Waiting for ${name}` : `Connect with ${name}`}</h2>
      <p className="hint">
        {person.invite
          ? `Once ${name} opens your invite and says yes, you two can skip the links.`
          : `Offers, payments and nudges go straight to each other's ${APP_NAME}, with an alert. No more links.`}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="btn-row">
        <button
          className={`btn ${person.invite ? "" : "primary"}`}
          disabled={busy}
          onClick={invite}
        >
          {busy ? "One second…" : person.invite ? "Send it again" : `Invite ${name}`}
        </button>
        {person.invite && (
          <button className="btn" data-feel="trash" onClick={() => disconnect(person.id!)}>
            Take it back
          </button>
        )}
      </div>
      {sheet}
    </section>
  );
}

/** Everything about being connected, a tap away from their page. */
export function ConnectedPill({ person }: { person: Person }) {
  const [open, setOpen] = useState(false);
  if (!isConnected(person)) return null;
  return (
    <>
      <button type="button" className="hero-pills-link" onClick={() => setOpen(true)}>
        Connected
      </button>
      {open && <ConnectionSheet person={person} onClose={() => setOpen(false)} />}
    </>
  );
}

function ConnectionSheet({ person, onClose }: { person: Person; onClose: () => void }) {
  const [alerts, setAlerts] = useState<string>();
  const name = firstName(person.name);
  const check = () => void nativeExtras()?.mail.alerts().then(setAlerts, () => {});
  useEffect(() => {
    check();
    // Back from the Settings app, maybe with a different answer.
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, []);

  const report = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    `Report someone on ${APP_NAME}`,
  )}&body=${encodeURIComponent(
    "What happened? A screenshot helps, since we can't see what people send each other.\n\n",
  )}`;

  return (
    <Modal title={`You and ${name}`} onClose={onClose}>
      <div className="stack">
        <p style={{ margin: 0 }}>
          What you send {name} goes straight to their {APP_NAME}, through iCloud. Nothing goes on
          either tab until you've both agreed.
        </p>
        {alerts !== undefined && alerts !== "on" && (
          <>
            <p className="hint">
              Alerts are off, so you'll only see what {name} sends when you open the app.
            </p>
            <button
              className="btn primary block"
              onClick={() => void nativeExtras()?.mail.askForAlerts().then(check)}
            >
              Turn on alerts
            </button>
          </>
        )}
        <button
          className="btn block"
          data-feel="nope"
          onClick={async () => {
            if (!confirm(`Disconnect from ${name}? Your tab stays, and links still work.`)) return;
            await disconnect(person.id!);
            onClose();
          }}
        >
          Disconnect
        </button>
        <button
          className="btn danger block"
          data-feel="nope"
          onClick={async () => {
            const groups = await stepOutPlan(person.id!);
            const about = groups.length > 0 ? ` ${groups.join(" ")}` : "";
            if (!confirm(`Block ${name}? Nothing they send will open here, links included.${about}`)) {
              return;
            }
            await block(person.id!);
            onClose();
            // Only after they're blocked, so a bad connection can't get in the way.
            stepAwayFrom(person.id!).catch((err) =>
              alert(err instanceof Error ? err.message : "A group you share didn't answer. Try again."),
            );
          }}
        >
          Block {name}
        </button>
        <a className="btn ghost link-btn" href={report}>
          Report {name}
        </a>
        <p className="hint" style={{ textAlign: "center" }}>
          Reports go to {SUPPORT_EMAIL}.
        </p>
      </div>
    </Modal>
  );
}
