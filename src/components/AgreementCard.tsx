import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Debt, Payment, Person } from "../db/models";
import { canProposeDebt, proposeDebt, useDealForDebt } from "../features/deals/api";
import { isConnected } from "../features/mail";
import { deletePayment, confirmPayment } from "../features/payments/api";
import { formatDate, formatMoney } from "../lib/format";
import { firstName } from "../lib/who";
import { CloseSheet, PaymentSheet } from "./TellSheets";

interface Props {
  debt: Debt;
  payments: Payment[];
  person: Person;
}

/**
 * Where this debt stands between the two people: just my own note, waiting on
 * their OK, or agreed — plus anything that still has to be sent to them.
 */
export function AgreementCard({ debt, payments, person }: Props) {
  const name = firstName(person.name);
  const navigate = useNavigate();
  const deal = useDealForDebt(debt.id);
  const [sharing, setSharing] = useState<Payment | "close" | null>(null);
  const waiting = payments.filter((p) => p.status !== undefined);
  const inTalks = deal?.status === "myMove" || deal?.status === "theirMove";
  const iAmOwed = debt.direction === "owedToMe";
  // A connected friend has heard already.
  const closedByMe =
    debt.uid !== undefined && iAmOwed && debt.status !== "open" && !isConnected(person);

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
        <CloseSheet debt={debt} person={person} onClose={() => setSharing(null)} />
      )}
      {sharing !== null && sharing !== "close" && (
        <PaymentSheet
          debt={debt}
          payment={sharing}
          person={person}
          onClose={() => setSharing(null)}
        />
      )}
    </section>
  );
}
