import { useState } from "react";
import { ME_ID, type Person, type Trip } from "../../db/models";
import { mySender } from "../../features/identity";
import { canConnect, isConnected } from "../../features/mail";
import { usePeople } from "../../features/people/api";
import { useSettings } from "../../features/settings";
import { isMine } from "../../features/trips/api";
import { myMid } from "../../features/trips/out";
import { leaveTrip, shareTrip } from "../../features/trips/shared";
import { APP_NAME } from "../../lib/brand";
import { feel } from "../../lib/feel";
import { listNames } from "../../lib/format";
import { nativeExtras } from "../../lib/platform";
import { isShared, memberFor } from "../../lib/room";
import { standing } from "../../lib/thread";
import { firstName } from "../../lib/who";
import { Modal } from "../Modal";
import { NameForm } from "../NameForm";
import { InviteButton } from "./People";

const said = (err: unknown) =>
  err instanceof Error ? err.message : "iCloud didn't answer. Try again.";

/** Mine to open up: it isn't shared, and nobody else's copy of it is out there
 *  with somebody else in charge. */
const canShareIt = (trip: Trip): boolean =>
  canConnect() &&
  !isShared(trip) &&
  trip.participantIds.includes(ME_ID) &&
  trip.participantIds.length > 1 &&
  (trip.host === undefined || trip.host === myMid(trip));

/** What a group still needs from me before everyone's in on it. */
export function SharingCard({ trip }: { trip: Trip }) {
  const people = usePeople();
  const [open, setOpen] = useState(false);
  if (!people) return null;

  const host = trip.members?.find((m) => m.mid === trip.host);
  if (trip.ended) {
    const mine = host?.participantId === ME_ID;
    return (
      <section className="card connect">
        <h2>This is your copy</h2>
        <p className="hint">
          {trip.ended === "left"
            ? mine
              ? "You stopped sharing it. Everyone kept what was here."
              : "You left. What you add now stays on your phone."
            : mine
              ? "iCloud doesn't have this group anymore. Share it again to keep going together."
              : `${firstName(host?.name ?? "Whoever started it")} stopped sharing it, or took you out. What you add now stays on your phone.`}
        </p>
        {canShareIt(trip) && (
          <button className="btn block" onClick={() => setOpen(true)}>
            Share it again
          </button>
        )}
        {open && <ShareGroupSheet trip={trip} people={people} onClose={() => setOpen(false)} />}
      </section>
    );
  }

  if (canShareIt(trip)) {
    return (
      <section className="card connect">
        <h2>Let everyone add to it</h2>
        <p className="hint">
          Right now it's only on your phone. Share it, and everyone can put in the rides, meals and
          rooms they paid for.
        </p>
        <button className="btn primary block" onClick={() => setOpen(true)}>
          Share this group
        </button>
        {open && <ShareGroupSheet trip={trip} people={people} onClose={() => setOpen(false)} />}
      </section>
    );
  }

  // Shared, and somebody still has to connect with me before they can come in.
  if (!isShared(trip) || !isMine(trip) || !canConnect()) return null;
  const outside = trip.participantIds
    .map((id) => people.find((p) => p.id === id))
    .filter((p) => p && !p.blocked && standing(trip, p.id!, isConnected(p)) === "connect");
  const next = outside[0];
  if (!next) return null;
  return (
    <section className="card connect">
      <h2>{listNames(outside.map((p) => firstName(p!.name)))} can't see this yet</h2>
      <p className="hint">
        {next.invite
          ? `${firstName(next.name)} has your invite. They're let in as soon as they say yes.`
          : outside.length > 1
            ? "Connect with each of them once, and they're let in on their own."
            : "Connect with them once, and they're let in on their own."}
      </p>
      <InviteButton key={next.id} person={next} />
    </section>
  );
}

function ShareGroupSheet({
  trip,
  people,
  onClose,
}: {
  trip: Trip;
  people: Person[];
  onClose: () => void;
}) {
  const settings = useSettings();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!settings) return null;
  const me = mySender(settings);

  async function share() {
    setBusy(true);
    setError("");
    try {
      await shareTrip(trip.id!);
      feel("deal");
      onClose();
      void nativeExtras()?.mail.askForAlerts();
    } catch (err) {
      setError(said(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={`Share ${trip.name}`} onClose={onClose}>
      {!me ? (
        <NameForm />
      ) : (
        <div className="stack">
          <p style={{ margin: 0 }}>
            Everyone gets the whole list in their own {APP_NAME} and can add to it. This is how
            their names will show up:
          </p>
          <div className="lines">
            <div className="line">
              <b>{me.name}</b>
              <span className="muted">You</span>
            </div>
            {trip.participantIds
              .filter((id) => id !== ME_ID)
              .map((id) => {
                const person = people.find((p) => p.id === id);
                return (
                  <div className="line" key={id}>
                    <b>{person?.name ?? "Someone"}</b>
                    <span className="muted">
                      {isConnected(person) ? "Invited right away" : "Connects with you first"}
                    </span>
                  </div>
                );
              })}
          </div>
          <p className="hint">
            It's kept in your iCloud. Something can only be changed by you, by whoever added it, or
            by whoever paid for it. {trip.note ? "Your note and any" : "Any"} receipt photos stay on
            your phone.
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="btn primary block" data-feel="none" disabled={busy} onClick={share}>
            {busy ? "Setting it up…" : "Share it"}
          </button>
        </div>
      )}
    </Modal>
  );
}

/** Out of somebody else's, or the end of mine. */
export function LeaveButton({ trip, netCents }: { trip: Trip; netCents: number }) {
  const [busy, setBusy] = useState(false);
  if (!isShared(trip) || !memberFor(trip, ME_ID)) return null;
  const mine = isMine(trip);
  return (
    <button
      type="button"
      className="btn block"
      data-feel="nope"
      disabled={busy}
      onClick={async () => {
        const uneven = netCents === 0 ? "" : " You're not even yet, so say how you'll settle first.";
        const words = mine
          ? "Stop sharing it? Everyone keeps a copy, and nobody's changes reach the others anymore."
          : `Leave ${trip.name}? You keep a copy, and what you were part of still counts.${uneven}`;
        if (!confirm(words)) return;
        setBusy(true);
        try {
          await leaveTrip(trip);
        } catch (err) {
          alert(said(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "One second…" : mine ? "Stop sharing" : "Leave the group"}
    </button>
  );
}
