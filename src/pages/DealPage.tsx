import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { DealTermsForm } from "../components/DealTermsForm";
import { Header } from "../components/Header";
import { Modal } from "../components/Modal";
import { ShareSheet } from "../components/ShareSheet";
import type { Deal } from "../db/models";
import {
  acceptDeal,
  counterDeal,
  declineDeal,
  deleteDeal,
  useDeal,
} from "../features/deals/api";
import { usePerson } from "../features/people/api";
import {
  counterIdeas,
  currentTerms,
  describeChanges,
  describeTerms,
  outgoingDealMessage,
} from "../lib/deal";
import { formatMoney } from "../lib/format";

/** The text that goes above the link, depending on where things stand. */
function outgoingText(deal: Deal, name: string): string {
  const terms = currentTerms(deal);
  const summary = describeTerms(terms).join(", ");
  if (deal.status === "agreed") return `Deal, ${name}! 🤝 ${summary}. Tap to put it on your tab:`;
  if (deal.status === "declined") return `Gonna pass on this one, ${name}:`;
  const what = terms.description ? ` for ${terms.description}` : "";
  if (deal.rounds.length > 1) return `Counteroffer, ${name}: ${summary}${what}. Deal?`;
  return deal.iLend
    ? `${name}, I can spot you${what}: ${summary}. Deal?`
    : `${name}, can you spot me${what}? ${summary}. Deal?`;
}

export function DealPage() {
  const { id } = useParams();
  const dealId = id ? Number(id) : undefined;
  const deal = useDeal(dealId);
  const person = usePerson(deal?.personId);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [countering, setCountering] = useState(false);
  const sending = params.has("send");
  const setSending = (on: boolean) => setParams(on ? { send: "1" } : {}, { replace: true });

  if (!deal || !person) return null;
  const name = person.name.split(/\s+/)[0];
  const terms = currentTerms(deal);
  const canSend =
    deal.status === "theirMove" || (deal.status !== "myMove" && deal.closedBy === "me");

  const headline = {
    myMove: "Your move",
    theirMove: `Waiting on ${name}`,
    agreed: "It's a deal 🤝",
    declined: "No deal",
  }[deal.status];

  async function remove() {
    if (!confirm("Delete this negotiation? Anything already on the tab stays.")) return;
    await deleteDeal(deal!.id!);
    navigate("/", { replace: true });
  }

  return (
    <div className="app">
      <Header title={person.name} back />
      <main className="app-main">
        <section className="card summary-card">
          <div className="net" style={{ fontSize: "1.7rem" }}>
            {headline}
          </div>
          <div className="sub">
            {deal.iLend ? `You lend ${name}` : `${name} lends you`}{" "}
            {formatMoney(terms.amountCents, terms.currency)}
            {terms.description ? ` for ${terms.description}` : ""}
          </div>
        </section>

        <div className="thread">
          {deal.rounds.map((round, i) => (
            <div key={i} className={`bubble ${round.by}`}>
              <div className="who">
                {round.by === "me" ? "You" : name}
                {i === 0 ? " offered" : " countered"}
              </div>
              <ul>
                {(i === 0
                  ? describeTerms(round.terms)
                  : describeChanges(deal.rounds[i - 1].terms, round.terms)
                ).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {round.note && <p className="note">“{round.note}”</p>}
            </div>
          ))}
        </div>

        {deal.status === "myMove" && (
          <div className="stack">
            <button
              className="btn primary block"
              onClick={async () => {
                await acceptDeal(deal.id!);
                setSending(true);
              }}
            >
              Deal
            </button>
            {counterIdeas(terms, deal.iLend).length > 0 && (
              <div className="chip-list">
                {counterIdeas(terms, deal.iLend).map((idea) => (
                  <button
                    key={idea.label}
                    type="button"
                    className="chip"
                    onClick={async () => {
                      await counterDeal(deal.id!, idea.terms);
                      setSending(true);
                    }}
                  >
                    {idea.label}
                  </button>
                ))}
              </div>
            )}
            <div className="btn-row">
              <button className="btn" onClick={() => setCountering(true)}>
                Counter
              </button>
              <button
                className="btn danger"
                onClick={async () => {
                  await declineDeal(deal.id!);
                  setSending(true);
                }}
              >
                No deal
              </button>
            </div>
          </div>
        )}

        {canSend && (
          <button
            className={`btn block ${deal.status === "theirMove" || deal.status === "agreed" ? "primary" : ""}`}
            onClick={() => setSending(true)}
          >
            {deal.status === "theirMove" ? `Send it to ${name}` : `Let ${name} know`}
          </button>
        )}
        {deal.status === "agreed" && deal.debtId !== undefined && (
          <Link className="btn block link-btn" to={`/debt/${deal.debtId}`}>
            See it on the tab
          </Link>
        )}
        {deal.status === "theirMove" && (
          <p className="hint">
            {name}'s answer comes back as a link. Open it here, or copy it and use + then Open a
            link.
          </p>
        )}
        <button className="btn danger block" onClick={remove}>
          Delete negotiation
        </button>
      </main>

      {countering && (
        <Modal title="Counteroffer" onClose={() => setCountering(false)}>
          <DealTermsForm
            initial={terms}
            submitLabel="Counter"
            onSubmit={async (next, note) => {
              await counterDeal(deal.id!, next, note);
              setCountering(false);
              setSending(true);
            }}
          />
        </Modal>
      )}
      {sending && canSend && (
        <ShareSheet
          title={`Send to ${name}`}
          hint={
            deal.status === "theirMove"
              ? `${name} can accept, counter, or pass.`
              : `Opening it updates ${name}'s copy.`
          }
          text={outgoingText(deal, name)}
          message={(me) => outgoingDealMessage(deal, me)!}
          onClose={() => setSending(false)}
        />
      )}
    </div>
  );
}
