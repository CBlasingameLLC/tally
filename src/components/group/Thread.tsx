import { useEffect, useMemo, useState } from "react";
import { ME_ID, type Trip, type TripExpense, type TripSettlement } from "../../db/models";
import { useOutgoing } from "../../features/courier";
import { receiptObjectUrl, useReceiptForTripExpense } from "../../features/receipts/api";
import {
  deleteTripExpense,
  participantLabel,
  type ParticipantOption,
} from "../../features/trips/api";
import { myMid, useNotSent } from "../../features/trips/out";
import { expenseIcon } from "../../lib/expenseKind";
import { formatMoney } from "../../lib/format";
import { isShared, mayChange, paymentCounts } from "../../lib/room";
import { smooth } from "../../lib/smooth";
import { buildThread, dayLabel } from "../../lib/thread";
import { firstName } from "../../lib/who";
import { Icon } from "../Icon";
import { deleteAction, SwipeRow } from "../SwipeRow";

/** What people call each other in a group: "You", or a first name. */
export const callThem = (id: number, options: ParticipantOption[] | undefined): string =>
  id === ME_ID ? "You" : firstName(participantLabel(id, options));

/** Everything anyone's done here, like the group chat it came from: what I paid
 *  for on my side in my color, what they did on theirs. */
export function Thread({
  trip,
  expenses,
  payments,
  options,
  seenBefore,
  onOpen,
  onEdit,
}: {
  trip: Trip;
  expenses: TripExpense[];
  payments: TripSettlement[];
  options: ParticipantOption[] | undefined;
  /** What was new when I opened the page stays marked while I'm on it. */
  seenBefore: number;
  onOpen: (item: { expense: TripExpense } | { payment: TripSettlement }) => void;
  onEdit: (expense: TripExpense) => void;
}) {
  const days = useMemo(() => buildThread(trip, expenses, payments), [trip, expenses, payments]);
  const { failed } = useOutgoing();
  const stuck = useNotSent(trip.id!, failed);
  const me = myMid(trip);
  const isNew = ({ by, sentAt }: TripExpense | TripSettlement) =>
    isShared(trip) && by !== me && (sentAt ?? 0) > seenBefore;

  return (
    <div className="thread" ref={smooth}>
      {days.map(({ day, items }) => (
        <section key={day} aria-label={dayLabel(day)}>
          <h2 className="thread-day">{dayLabel(day)}</h2>
          <div className="thread-items" ref={smooth}>
            {items.map((item) =>
              item.kind === "expense" ? (
                <Bubble
                  key={item.key}
                  trip={trip}
                  expense={item.expense}
                  options={options}
                  fresh={isNew(item.expense)}
                  stuck={stuck.has(item.expense.uid ?? "")}
                  onOpen={() => onOpen({ expense: item.expense })}
                  onEdit={() => onEdit(item.expense)}
                />
              ) : item.kind === "paid" ? (
                <PaymentLine
                  key={item.key}
                  trip={trip}
                  payment={item.payment}
                  options={options}
                  fresh={isNew(item.payment)}
                  stuck={stuck.has(item.payment.uid ?? "")}
                  onOpen={() => onOpen({ payment: item.payment })}
                />
              ) : (
                <p key={item.key} className="thread-line">
                  {callThem(item.member.participantId, options)} joined
                </p>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

function Bubble({
  trip,
  expense,
  options,
  fresh,
  stuck,
  onOpen,
  onEdit,
}: {
  trip: Trip;
  expense: TripExpense;
  options: ParticipantOption[] | undefined;
  fresh: boolean;
  stuck: boolean;
  onOpen: () => void;
  onEdit: () => void;
}) {
  const { paidByParticipantId: payer, splits, totalCents } = expense;
  const mine = payer === ME_ID;
  const name = callThem(payer, options);
  const part = splits.find((s) => s.participantId === ME_ID)?.amountCents ?? 0;
  const money = (cents: number) => formatMoney(cents, trip.currency);
  const adder = trip.members?.find((m) => m.mid === expense.by)?.participantId;
  const share = !trip.participantIds.includes(ME_ID)
    ? `Split ${splits.length} way${splits.length === 1 ? "" : "s"}`
    : mine
      ? part === totalCents
        ? "All yours"
        : `${money(totalCents - part)} comes back to you`
      : part > 0
        ? `Your part is ${money(part)}`
        : "You're not in on this one";
  const may = mayChange(trip, expense, myMid(trip));

  return (
    <SwipeRow
      actions={
        may
          ? [
              { label: "Edit", icon: "edit", onAction: onEdit },
              deleteAction(() => void deleteTripExpense(expense.id!)),
            ]
          : []
      }
    >
      <div className={`said ${mine ? "mine" : "theirs"}`}>
        {!mine && (
          <span className="face" aria-hidden="true">
            {name[0]?.toUpperCase()}
          </span>
        )}
        <button type="button" className="bubble" onClick={onOpen}>
          {!mine && <span className="bubble-who">{name}</span>}
          <span className="bubble-main">
            <Icon name={expenseIcon(expense.description)} size={26} />
            <span className="grow">
              <span className="bubble-what">{expense.description || "Expense"}</span>
              <span className="bubble-cost">{money(totalCents)}</span>
            </span>
            <ReceiptThumb expenseId={expense.id!} />
          </span>
          <span className="bubble-part">{share}</span>
          {adder !== undefined && adder !== payer && (
            <span className="bubble-by">
              {adder === ME_ID ? "You" : callThem(adder, options)} added it
            </span>
          )}
          {stuck && <span className="bubble-by">Not sent yet</span>}
        </button>
        {fresh && <span className="fresh">New</span>}
      </div>
    </SwipeRow>
  );
}

function PaymentLine({
  trip,
  payment,
  options,
  fresh,
  stuck,
  onOpen,
}: {
  trip: Trip;
  payment: TripSettlement;
  options: ParticipantOption[] | undefined;
  fresh: boolean;
  stuck: boolean;
  onOpen: () => void;
}) {
  const { fromParticipantId: from, toParticipantId: to } = payment;
  const counts = paymentCounts(trip, payment);
  return (
    <button type="button" className="thread-line paid" onClick={onOpen}>
      {counts && <Icon name="check" size={16} />}
      <span>
        {callThem(from, options)} paid {to === ME_ID ? "you" : callThem(to, options)}{" "}
        <b>{formatMoney(payment.amountCents, trip.currency)}</b>
        {!counts && ` · waiting on ${to === ME_ID ? "you" : callThem(to, options)}`}
        {stuck && " · not sent yet"}
      </span>
      {fresh && <span className="fresh">New</span>}
    </button>
  );
}

/** The photo of a receipt, which only ever lives on this phone. */
export function useReceiptPhoto(expenseId: number): string | undefined {
  const receipt = useReceiptForTripExpense(expenseId);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!receipt) {
      setUrl(undefined);
      return;
    }
    const made = receiptObjectUrl(receipt.imageBlob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [receipt]);
  return url;
}

function ReceiptThumb({ expenseId }: { expenseId: number }) {
  const url = useReceiptPhoto(expenseId);
  return url ? <img className="bubble-photo" src={url} alt="Receipt" /> : null;
}
