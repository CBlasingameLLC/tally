import { useState } from "react";
import { ME_ID, type Trip } from "../../db/models";
import { usePeople } from "../../features/people/api";
import { addTripSettlement, type ParticipantOption } from "../../features/trips/api";
import { feel } from "../../lib/feel";
import {
  formatMoney,
  fromDateInputValue,
  parseMoneyToCents,
  toDateInputValue,
} from "../../lib/format";
import { isShared, memberFor } from "../../lib/room";
import { smooth } from "../../lib/smooth";
import { standing } from "../../lib/thread";
import type { SuggestedSettlement } from "../../lib/tripSplit";
import { Modal } from "../Modal";
import { NudgeSheet } from "../NudgeSheet";
import { PaySheet } from "../PaySheet";
import { callThem } from "./Thread";

const MOST = 4;

/** The fewest payments that make everyone even. */
export function SquareUp({
  trip,
  suggested,
  options,
  onSettle,
}: {
  trip: Trip;
  suggested: SuggestedSettlement[];
  options: ParticipantOption[] | undefined;
  onSettle: (s: SuggestedSettlement) => void;
}) {
  const [all, setAll] = useState(false);
  if (suggested.length === 0) return null;
  // Mine first. The rest is there so the whole thing adds up.
  const isMine = (s: SuggestedSettlement) =>
    s.fromParticipantId === ME_ID || s.toParticipantId === ME_ID;
  const sorted = [...suggested].sort((a, b) => Number(isMine(b)) - Number(isMine(a)));
  // A big group's list would push everything else off the screen.
  const shown = all || sorted.length <= MOST ? sorted : sorted.slice(0, MOST - 1);
  return (
    <>
      <div className="section-title">To get even</div>
      <div className="list" ref={smooth}>
        {shown.map((s) => {
          const { fromParticipantId: from, toParticipantId: to } = s;
          const title =
            to === ME_ID
              ? `${callThem(from, options)} pays you`
              : `${callThem(from, options)} ${from === ME_ID ? "pay" : "pays"} ${callThem(to, options)}`;
          const amount = (
            <span className={`amount ${to === ME_ID ? "pos" : from === ME_ID ? "neg" : ""}`}>
              {formatMoney(s.amountCents, trip.currency)}
            </span>
          );
          // Between two people who both have the group on their own phone, it's
          // theirs to sort out.
          const theirs =
            !isMine(s) && [from, to].every((id) => standing(trip, id, false) === "in");
          const key = `${from}-${to}`;
          if (theirs) {
            return (
              <div className="row still" key={key}>
                <span className="grow title">{title}</span>
                {amount}
              </div>
            );
          }
          return (
            <button type="button" className="row" key={key} onClick={() => onSettle(s)}>
              <span className="grow">
                <span className="title">{title}</span>
                <br />
                <span className="meta">
                  {from === ME_ID
                    ? "Pay it, or say you did"
                    : to === ME_ID
                      ? "Got it? Or nudge them"
                      : "Tap if it's been paid"}
                </span>
              </span>
              {amount}
            </button>
          );
        })}
        {shown.length < sorted.length && (
          <button type="button" className="btn ghost" onClick={() => setAll(true)}>
            Show {sorted.length - shown.length} more
          </button>
        )}
      </div>
    </>
  );
}

/** Paying up, or saying that somebody has. */
export function SettleSheet({
  trip,
  settling,
  options,
  onClose,
}: {
  trip: Trip;
  /** Left out for a payment nobody suggested. */
  settling?: SuggestedSettlement;
  options: ParticipantOption[] | undefined;
  onClose: () => void;
}) {
  const people = usePeople();
  const inIt = options?.filter((o) => trip.participantIds.includes(o.id)) ?? [];
  const [from, setFrom] = useState(settling?.fromParticipantId ?? inIt[0]?.id ?? ME_ID);
  const [to, setTo] = useState(settling?.toParticipantId ?? inIt[1]?.id ?? ME_ID);
  const [amount, setAmount] = useState(settling ? (settling.amountCents / 100).toFixed(2) : "");
  const [date, setDate] = useState(toDateInputValue(Date.now()));
  const [note, setNote] = useState("");
  const [nudging, setNudging] = useState(false);
  const [error, setError] = useState("");
  const { currency } = trip;

  /** Whether the person who's owed will be asked if it got there. */
  const asksThem =
    isShared(trip) &&
    to !== ME_ID &&
    (memberFor(trip, to)?.mid === trip.host || memberFor(trip, to)?.joinedAt !== undefined);

  async function record(cents: number, when: number, what: string | undefined) {
    try {
      await addTripSettlement(trip.id!, from, to, cents, when, what);
      feel("paid");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't save. Try again.");
    }
  }

  async function save() {
    const cents = parseMoneyToCents(amount);
    if (!cents || cents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (from === to) {
      setError("Pick two different people.");
      return;
    }
    if (settling && cents > settling.amountCents) {
      setError(`That's more than the ${formatMoney(settling.amountCents, currency)} owed.`);
      return;
    }
    await record(cents, fromDateInputValue(date), note);
  }

  const payee = people?.find((p) => p.id === to);
  const payer = people?.find((p) => p.id === from);
  if (settling && from === ME_ID && payee) {
    return (
      <PaySheet
        person={payee}
        outstandingCents={settling.amountCents}
        currency={currency}
        description={trip.name}
        needsConfirmation={asksThem}
        onPaid={(cents, how) => record(cents, Date.now(), how)}
        onClose={onClose}
      />
    );
  }
  if (nudging && settling && payer) {
    return (
      <NudgeSheet
        person={payer}
        amountCents={settling.amountCents}
        currency={currency}
        description={trip.name}
        onClose={onClose}
      />
    );
  }

  const pick = (label: string, chosen: number, choose: (id: number) => void) => (
    <div className="field">
      <label>{label}</label>
      <div className="chip-list">
        {inIt.map((o) => (
          <button
            type="button"
            key={o.id}
            className={`chip ${chosen === o.id ? "active" : ""}`}
            aria-pressed={chosen === o.id}
            onClick={() => choose(o.id)}
          >
            {o.name}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <Modal
      title={
        settling
          ? `${callThem(from, options)} paid ${to === ME_ID ? "you" : callThem(to, options)}`
          : "Write down a payment"
      }
      onClose={onClose}
    >
      {!settling && pick("Who paid", from, setFrom)}
      {!settling && pick("Who got it", to, setTo)}
      <div className="field">
        <label htmlFor="settle-amount">Amount</label>
        <input
          id="settle-amount"
          className="num"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
        />
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="settle-date">Date</label>
          <input
            id="settle-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="settle-note">Note (optional)</label>
          <input
            id="settle-note"
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Venmo"
          />
        </div>
      </div>
      {asksThem && (
        <p className="hint" style={{ marginBottom: 12 }}>
          It counts once {callThem(to, options)} says it got there.
        </p>
      )}
      {error && (
        <p className="error" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}
      <div className="stack">
        <button className="btn primary block" data-feel="none" onClick={save}>
          {settling && to === ME_ID ? "Got it" : "Save it"}
        </button>
        {settling && to === ME_ID && payer && (
          <button className="btn block" onClick={() => setNudging(true)}>
            Not yet. Nudge {callThem(from, options)}
          </button>
        )}
      </div>
    </Modal>
  );
}
