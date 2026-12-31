import { useState } from "react";
import { ME_ID, type Trip, type TripExpense, type TripSettlement } from "../../db/models";
import {
  confirmTripSettlement,
  deleteTripExpense,
  deleteTripSettlement,
  type ParticipantOption,
} from "../../features/trips/api";
import { myMid } from "../../features/trips/out";
import { feel } from "../../lib/feel";
import { formatDate, formatMoney, listNames } from "../../lib/format";
import { isShared, mayChange, mayRemovePayment, paymentCounts } from "../../lib/room";
import { Modal } from "../Modal";
import { callThem, useReceiptPhoto } from "./Thread";

/** In the middle of a sentence. */
const inside = (id: number, options: ParticipantOption[] | undefined) =>
  id === ME_ID ? "you" : callThem(id, options);

/** One expense, down to who had what. */
export function ExpenseDetails({
  trip,
  expense,
  options,
  onEdit,
  onClose,
}: {
  trip: Trip;
  expense: TripExpense;
  options: ParticipantOption[] | undefined;
  onEdit: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const photo = useReceiptPhoto(expense.id!);
  const money = (cents: number) => formatMoney(cents, trip.currency);
  const may = mayChange(trip, expense, myMid(trip));
  const adder = trip.members?.find((m) => m.mid === expense.by)?.participantId;
  const host = trip.members?.find((m) => m.mid === trip.host)?.participantId;
  const extras: [string, number | undefined][] = [
    ["Tax", expense.taxCents],
    ["Tip", expense.tipCents],
    ["Discount", expense.discountCents && -expense.discountCents],
  ];

  async function remove() {
    // In a shared group there's Undo until it's sent. Otherwise this is it.
    if (!isShared(trip) && !confirm(`Delete "${expense.description}"? This can't be undone.`)) return;
    try {
      await deleteTripExpense(expense.id!);
      feel("trash");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    }
  }

  return (
    <Modal title={expense.description || "Expense"} onClose={onClose}>
      <div className="big-money">{money(expense.totalCents)}</div>
      <p className="muted" style={{ margin: "2px 0 14px" }}>
        {callThem(expense.paidByParticipantId, options)} paid, {formatDate(expense.date)}
        {adder !== undefined &&
          adder !== expense.paidByParticipantId &&
          `. ${callThem(adder, options)} added it.`}
      </p>
      <div className="lines">
        {expense.splits.map((s) => (
          <div className="line" key={s.participantId}>
            <span>{s.participantId === ME_ID ? "Your part" : callThem(s.participantId, options)}</span>
            <b>{money(s.amountCents)}</b>
          </div>
        ))}
      </div>
      {!!expense.items?.length && (
        <>
          <div className="section-title">Who had what</div>
          <div className="lines">
            {expense.items.map((item, i) => (
              <div className="line" key={i}>
                <span>
                  {item.description}{" "}
                  <span className="muted">
                    {listNames(item.participantIds.map((id) => inside(id, options)))}
                  </span>
                </span>
                <span>{money(item.amountCents)}</span>
              </div>
            ))}
            {extras.map(
              ([label, cents]) =>
                !!cents && (
                  <div className="line muted" key={label}>
                    <span>{label}</span>
                    <span>{money(cents)}</span>
                  </div>
                ),
            )}
          </div>
        </>
      )}
      {photo && <img className="receipt-photo" src={photo} alt="Receipt" />}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {may ? (
        <div className="btn-row" style={{ marginTop: 16 }}>
          <button className="btn danger" data-feel="none" onClick={remove}>
            Delete
          </button>
          <button className="btn primary" onClick={onEdit}>
            Edit
          </button>
        </div>
      ) : (
        <p className="hint" style={{ marginTop: 14 }}>
          Only {listNames([
            ...new Set(
              [adder, expense.paidByParticipantId, host]
                .filter((id) => id !== undefined)
                .map((id) => callThem(id!, options)),
            ),
          ]).replace(" and ", " or ")}{" "}
          can change this.
        </p>
      )}
    </Modal>
  );
}

/** One payment between two people in the group. */
export function PaymentDetails({
  trip,
  payment,
  options,
  onClose,
}: {
  trip: Trip;
  payment: TripSettlement;
  options: ParticipantOption[] | undefined;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const { fromParticipantId: from, toParticipantId: to } = payment;
  const counts = paymentCounts(trip, payment);
  const toMe = to === ME_ID;

  async function run(work: Promise<void>, sound: "paid" | "nope" | "trash") {
    try {
      await work;
      feel(sound);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    }
  }

  return (
    <Modal title={`${callThem(from, options)} paid ${inside(to, options)}`} onClose={onClose}>
      <div className="big-money">{formatMoney(payment.amountCents, trip.currency)}</div>
      <p className="muted" style={{ margin: "2px 0 14px" }}>
        {formatDate(payment.date)}
        {payment.note ? ` · ${payment.note}` : ""}
      </p>
      {!counts && (
        <p style={{ margin: "0 0 14px" }}>
          {toMe
            ? "It counts once you say it reached you."
            : `It counts once ${callThem(to, options)} says it got there.`}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="stack">
        {toMe && !counts && (
          <button
            className="btn primary block"
            data-feel="none"
            onClick={() => run(confirmTripSettlement(payment.id!), "paid")}
          >
            Got it
          </button>
        )}
        {mayRemovePayment(trip, payment, myMid(trip)) && (
          <button
            className="btn danger block"
            data-feel="none"
            onClick={() => {
              if (
                !isShared(trip) &&
                !confirm("Take this payment off? What it paid will be owed again.")
              ) {
                return;
              }
              void run(deleteTripSettlement(payment.id!), toMe && !counts ? "nope" : "trash");
            }}
          >
            {toMe && !counts ? "It never came" : "Take it off"}
          </button>
        )}
      </div>
    </Modal>
  );
}
