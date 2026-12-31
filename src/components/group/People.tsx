import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ME_ID,
  type Person,
  type Trip,
  type TripExpense,
  type TripSettlement,
} from "../../db/models";
import { isConnected } from "../../features/mail";
import { usePeople } from "../../features/people/api";
import { isMine, participantLabel, type ParticipantOption } from "../../features/trips/api";
import { inviteAgain, inviteNow, takeOut, thisIs } from "../../features/trips/shared";
import { feel } from "../../lib/feel";
import { formatMoney } from "../../lib/format";
import { isShared, memberFor, paymentCounts } from "../../lib/room";
import { smooth } from "../../lib/smooth";
import { memberMath, standing, type Standing } from "../../lib/thread";
import type { ParticipantNet } from "../../lib/tripSplit";
import { useInvite } from "../Connect";
import { Modal } from "../Modal";
import { callThem } from "./Thread";

const TAGS: Partial<Record<Standing, string>> = {
  connect: "Not in yet",
  sending: "Inviting",
  waiting: "Invited",
  left: "Left",
};

/** Everyone in the group and where they stand, side by side. */
export function PeopleStrip({
  trip,
  nets,
  options,
  people,
  onOpen,
}: {
  trip: Trip;
  nets: ParticipantNet[] | undefined;
  options: ParticipantOption[] | undefined;
  people: Person[] | undefined;
  onOpen: (participantId: number) => void;
}) {
  return (
    <div className="faces" ref={smooth}>
      {[...trip.participantIds].sort((a, b) => Number(b === ME_ID) - Number(a === ME_ID)).map((id) => {
        const net = nets?.find((n) => n.participantId === id)?.netCents ?? 0;
        const tag = standing(trip, id, isConnected(people?.find((p) => p.id === id)));
        const name = callThem(id, options);
        return (
          <button
            type="button"
            key={id}
            className={`face-card ${id === ME_ID ? "me" : ""}`}
            onClick={() => onOpen(id)}
          >
            <span className="face" aria-hidden="true">
              {name[0]?.toUpperCase()}
            </span>
            <span className="face-name">{name}</span>
            <span className={`amount ${net === 0 ? "" : net > 0 ? "pos" : "neg"}`}>
              {net === 0 ? "Even" : formatMoney(Math.abs(net), trip.currency)}
            </span>
            <span className="face-tag">
              {(tag && TAGS[tag]) ??
                (net === 0
                  ? ""
                  : id === ME_ID
                    ? net > 0 ? "you're owed" : "you owe"
                    : net > 0 ? "is owed" : "owes")}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** One person in the group: how their number came to be, and getting them in. */
export function MemberSheet({
  trip,
  participantId,
  netCents,
  expenses,
  payments,
  options,
  onClose,
}: {
  trip: Trip;
  participantId: number;
  netCents: number;
  expenses: TripExpense[];
  payments: TripSettlement[];
  options: ParticipantOption[] | undefined;
  onClose: () => void;
}) {
  const people = usePeople();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isMe = participantId === ME_ID;
  const person = people?.find((p) => p.id === participantId);
  const name = callThem(participantId, options);
  const money = (cents: number) => formatMoney(cents, trip.currency);
  const { spentCents, partCents, settledCents } = memberMath(
    participantId,
    expenses,
    payments.filter((p) => paymentCounts(trip, p)),
  );
  const member = memberFor(trip, participantId);
  const where = standing(trip, participantId, isConnected(person));
  const started = member !== undefined && member.mid === trip.host;

  async function run(work: () => Promise<void>, then?: () => void) {
    setBusy(true);
    setError("");
    try {
      await work();
      then?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "iCloud didn't answer. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={isMe ? "You" : participantLabel(participantId, options)} onClose={onClose}>
      <div className="lines" style={{ marginBottom: 14 }}>
        <div className="line">
          <span>Paid for</span>
          <span>{money(spentCents)}</span>
        </div>
        <div className="line">
          <span>{isMe ? "Your" : "Their"} part of everything</span>
          <span>{money(-partCents)}</span>
        </div>
        {settledCents !== 0 && (
          <div className="line">
            <span>{settledCents > 0 ? "Paid back" : "Got back"}</span>
            <span>{money(settledCents)}</span>
          </div>
        )}
        <div className="line total">
          <b>
            {netCents === 0
              ? "All even"
              : netCents > 0
                ? isMe ? "You're owed" : "Is owed"
                : isMe ? "You owe" : "Owes"}
          </b>
          <b>{money(Math.abs(netCents))}</b>
        </div>
      </div>

      <div className="stack">
        {where && !isMe && (
          <p className="hint" style={{ fontSize: "0.95rem" }}>
            {started
              ? `${name} started this group.`
              : where === "in"
                ? `${name} has this group on their phone and can add to it.`
                : where === "left"
                  ? `${name} isn't in the group anymore. What they were part of still counts.`
                  : where === "connect"
                    ? `${name} can't see this yet. Connect with them and they'll be let in.`
                    : where === "sending"
                      ? `${name}'s invite hasn't gone out yet.`
                      : isMine(trip)
                        ? `${name} has an invite in their app and hasn't said yes yet.`
                        : `${name} hasn't joined yet.`}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {where === "connect" && isMine(trip) && person && !person.blocked && (
          <InviteButton person={person} />
        )}
        {where === "sending" && isMine(trip) && (
          <button className="btn primary block" disabled={busy} onClick={() => run(() => inviteNow(trip.id!, member!.mid))}>
            {busy ? "Sending…" : "Send it now"}
          </button>
        )}
        {(where === "waiting" || where === "left") && isMine(trip) && isConnected(person) && (
          <button
            className="btn block"
            disabled={busy}
            onClick={() => run(() => inviteAgain(trip, member!.mid), onClose)}
          >
            {busy ? "Sending…" : "Invite them again"}
          </button>
        )}
        {person && isShared(trip) && !isMine(trip) && !person.outbox && !person.remoteUid && (
          <AlreadyKnown trip={trip} person={person} onDone={onClose} />
        )}
        {!isMe && (
          <Link className="btn block link-btn" to={`/person/${participantId}`}>
            Open your tab with {name}
          </Link>
        )}
        {!isMe && !started && where && where !== "left" && isMine(trip) && (
          <button
            className="btn ghost danger"
            data-feel="none"
            disabled={busy}
            onClick={() => {
              if (!confirm(`Take ${name} out? They keep a copy of what's here so far, and what they were part of still counts.`)) {
                return;
              }
              void run(
                () => takeOut(trip, member!.mid),
                () => {
                  feel("nope");
                  onClose();
                },
              );
            }}
          >
            Take {name} out of the group
          </button>
        )}
      </div>
    </Modal>
  );
}

/** They have to be connected with me first, because that's how the key to the
 *  group reaches them and nobody else. */
export function InviteButton({ person }: { person: Person }) {
  const { invite, busy, error, sheet } = useInvite(person);
  const name = person.name.split(/\s+/)[0];
  return (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn primary block" disabled={busy} onClick={invite}>
        {busy ? "One second…" : person.invite ? `Send ${name}'s invite again` : `Connect with ${name}`}
      </button>
      {sheet}
    </>
  );
}

/** Somebody the group brought along may be on my list under another name. */
function AlreadyKnown({
  trip,
  person,
  onDone,
}: {
  trip: Trip;
  person: Person;
  onDone: () => void;
}) {
  const people = usePeople();
  const [open, setOpen] = useState(false);
  const mid = memberFor(trip, person.id!)?.mid;
  const others = people?.filter((p) => !trip.participantIds.includes(p.id!)) ?? [];
  if (!mid || others.length === 0) return null;
  if (!open) {
    return (
      <button type="button" className="btn block" onClick={() => setOpen(true)}>
        I know them by another name
      </button>
    );
  }
  return (
    <div className="field" style={{ margin: 0 }}>
      <label>Who are they on your list?</label>
      <div className="chip-list">
        {others.map((p) => (
          <button
            type="button"
            key={p.id}
            className="chip"
            onClick={() => {
              if (!confirm(`${person.name} is ${p.name}? Their part of this group moves to ${p.name}'s tab, for good.`)) {
                return;
              }
              void thisIs(trip.id!, mid, p.id!).then(onDone, (err) =>
                alert(err instanceof Error ? err.message : "That didn't work. Try again."),
              );
            }}
          >
            {p.name}
          </button>
        ))}
      </div>
    </div>
  );
}
