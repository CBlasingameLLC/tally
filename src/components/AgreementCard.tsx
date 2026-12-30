import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Debt, Payment } from "../db/models";
import { canProposeDebt, proposeDebt, useDealForDebt } from "../features/deals/api";
import { deletePayment, confirmPayment } from "../features/payments/api";
import { closeMessage, paymentMessage } from "../features/payments/shared";
import { formatDate, formatMoney } from "../lib/format";
import { ShareSheet } from "./ShareSheet";

interface Props {
  debt: Debt;
  payments: Payment[];
  /** First name of the other person. */
  name: string;
}

/**
 * Where this debt stands between the two people: just my own note, waiting on
 * their OK, or agreed — plus anything that still has to be sent to them.
 */
export function AgreementCard({ debt, payments, name }: Props) {
  const navigate = useNavigate();
  const deal = useDealForDebt(debt.id);
  const [sharing, setSharing] = useState<Payment | "close" | null>(null);
  const waiting = payments.filter((p) => p.status !== undefined);
  const inTalks = deal?.status === "myMove" || deal?.status === "theirMove";
  const iAmOwed = debt.direction === "owedToMe";
  const closedByMe = debt.uid !== undefined && iAmOwed && debt.status !== "open";

  if (!debt.uid && !inTalks && !canProposeDebt(debt, payments.length)) return null;

  return (
    <section className="card">
      <div className="section-title">Between you two</div>
      <div className="stack">
        {debt.uid ? (
          <p className="hint">
            {name} agreed to this{deal?.closedAt ? ` on ${formatDate(deal.closedAt)}` : ""}.
            {debt.dueDate ? ` Back by ${formatDate(debt.dueDate)}.` : ""}
            {debt.perk ? ` Plus: ${debt.perk}.` : ""}
          </p>
        ) : inTalks ? (
          <>
            <p className="hint">
              {deal.status === "myMove"
                ? `${name} answered. It's your move.`
                : `Waiting for ${name} to agree. Payments you record before then won't show on their phone.`}
            </p>
            <Link className="btn block link-btn" to={`/deal/${deal.id}`}>
              Open the deal
            </Link>
          </>
        ) : (
          <>
            <p className="hint">
              Only you can see this. Send it to {name} and, once they agree, payments clear on both
              phones.
            </p>
            <button
              className="btn block"
              onClick={async () => navigate(`/deal/${await proposeDebt(debt)}?send=1`)}
            >
              Get {name} to agree
            </button>
          </>
        )}

        {waiting.map((p) => (
          <div key={p.id} className="stack">
            <p style={{ margin: 0 }}>
              {p.status === "unseen"
                ? `${name} hasn't seen your ${formatMoney(p.amountCents, debt.currency)} yet.`
                : `Waiting for ${name} to confirm ${formatMoney(p.amountCents, debt.currency)}.`}
            </p>
            <div className="btn-row">
              <button className="btn primary" onClick={() => setSharing(p)}>
                Ask {name}
              </button>
              <button className="btn" data-feel="paid" onClick={() => confirmPayment(p.id!)}>
                They got it
              </button>
            </div>
            <button
              className="btn ghost danger"
              data-feel="trash"
              onClick={() => deletePayment(p.id!)}
            >
              I didn't send it
            </button>
          </div>
        ))}

        {closedByMe && (
          <button className="btn block" onClick={() => setSharing("close")}>
            Let {name} know it's {debt.status === "forgiven" ? "forgiven" : "settled"}
          </button>
        )}
      </div>

      {sharing === "close" && (
        <ShareSheet
          title={`Tell ${name}`}
          hint={`Opening it clears ${name}'s copy too.`}
          text={
            debt.status === "forgiven"
              ? `Forget about ${debt.description || "what you owe me"}, ${name}. We're good. ⛓️‍💥`
              : `We're all square on ${debt.description || "our tab"}, ${name} 🤝`
          }
          message={(me) => closeMessage(debt, me)}
          onClose={() => setSharing(null)}
        />
      )}
      {sharing !== null && sharing !== "close" && (
        <PaymentShareSheet
          debt={debt}
          payment={sharing}
          name={name}
          onClose={() => setSharing(null)}
        />
      )}
    </section>
  );
}

/** Tell the other person about a payment on a debt you've both agreed to. */
export function PaymentShareSheet({
  debt,
  payment,
  name,
  onClose,
}: {
  debt: Debt;
  payment: Payment;
  name: string;
  onClose: () => void;
}) {
  const amount = formatMoney(payment.amountCents, debt.currency);
  const what = debt.description ? ` for ${debt.description}` : "";
  const iPaid = debt.direction === "iOwe";
  return (
    <ShareSheet
      title={`Tell ${name}`}
      hint={
        iPaid
          ? `Once ${name} taps "Got it" and sends that back, it comes off both your tabs.`
          : `Opening it takes ${amount} off ${name}'s copy too.`
      }
      text={
        iPaid
          ? `Sent you ${amount}${what}${payment.note ? ` (${payment.note})` : ""}. Got it?`
          : `Got your ${amount}${what}, thank you! 🙌`
      }
      message={(me) => paymentMessage(debt, payment, me, iPaid ? "sent" : "received")}
      onClose={onClose}
    />
  );
}
