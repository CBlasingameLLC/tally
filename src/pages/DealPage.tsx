import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { DealTermsForm } from "../components/DealTermsForm";
import { Header } from "../components/Header";
import { Hero, toneClass } from "../components/Hero";
import { Modal } from "../components/Modal";
import { Offer } from "../components/Offer";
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
  describeExtras,
  describeTerms,
  isInChat,
  outgoingDealMessage,
} from "../lib/deal";
import { formatMoneyBrief } from "../lib/format";
import { Art } from "../components/Art";
import { feel } from "../lib/feel";

/** The text that goes above the link, depending on where things stand. */
function outgoingText(deal: Deal, name: string): string {
  const terms = currentTerms(deal);
  const summary = describeTerms(terms).join(", ");
  if (deal.status === "agreed") return `Deal, ${name}! 🤝 ${summary}. Tap to put it on your tab:`;
  if (deal.status === "declined") return `Gonna pass on this one, ${name}:`;
  const what = terms.description ? ` for ${terms.description}` : "";
  if (deal.rounds.length > 1) return `Counteroffer, ${name}: ${summary}${what}. Deal?`;
  if (terms.startDate !== undefined) {
    const whose = deal.iLend ? "you owe me" : "I owe you";
    return `${name}, can we shake on what ${whose}${what}? ${summary}. Deal?`;
  }
  return deal.iLend
    ? `${name}, I can spot you${what}: ${summary}. Deal?`
    : `${name}, can you spot me${what}? ${summary}. Deal?`;
}

/** Every round so far, for when it's gone back and forth enough to lose track. */
function History({ deal, name }: { deal: Deal; name: string }) {
  if (deal.rounds.length < 3) return null;
  return (
    <details className="history">
      <summary>How you got here</summary>
      <ol>
        {deal.rounds.map((round, i) => (
          <li key={i}>
            {round.by === "me" ? "You" : name}:{" "}
            {(i === 0
              ? describeTerms(round.terms)
              : describeChanges(deal.rounds[i - 1].terms, round.terms)
            ).join(", ")}
          </li>
        ))}
      </ol>
    </details>
  );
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
  const canSend =
    deal.status === "theirMove" || (deal.status !== "myMove" && deal.closedBy === "me");

  async function remove() {
    if (!confirm("Delete this negotiation? Anything already on the tab stays.")) return;
    feel("trash");
    await deleteDeal(deal!.id!);
    navigate("/", { replace: true });
  }

  const over = deal.status === "agreed" || deal.status === "declined";
  return (
    <>
      {over ? (
        <ClosedDeal deal={deal} name={name} onSend={() => setSending(true)} onDelete={remove} />
      ) : (
        <Table
          deal={deal}
          name={name}
          onCounter={() => setCountering(true)}
          onSend={() => setSending(true)}
          onDelete={remove}
        />
      )}
      {countering && (
        <Modal title="Counteroffer" onClose={() => setCountering(false)}>
          <DealTermsForm
            initial={currentTerms(deal)}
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
              ? `${name} can shake on it, counter, or walk away.`
              : `Opening it updates ${name}'s copy.`
          }
          text={outgoingText(deal, name)}
          message={(me) => outgoingDealMessage(deal, me)!}
          onClose={() => setSending(false)}
        />
      )}
    </>
  );
}

/** Still haggling: their side on top, mine below, hands reaching between. */
function Table({
  deal,
  name,
  onCounter,
  onSend,
  onDelete,
}: {
  deal: Deal;
  name: string;
  onCounter: () => void;
  onSend: () => void;
  onDelete: () => void;
}) {
  const myMove = deal.status === "myMove";
  const terms = currentTerms(deal);
  const myStake =
    terms.startDate === undefined
      ? deal.iLend ? "You'd lend" : "You want"
      : deal.iLend ? "You lent" : "You owe";
  const theirs = deal.rounds.filter((r) => r.by === "them");
  const mine = deal.rounds.filter((r) => r.by === "me");
  const ideas = myMove ? counterIdeas(terms, deal.iLend) : [];

  return (
    <div className="app tone-them">
      <Header title={myMove ? "Your move" : `Waiting on ${name}`} back />
      <main className="sides">
        <section className={`side them ${myMove ? "" : "dim"}`}>
          <div className="side-head">
            <h2>
              {name}
              {theirs.length === 0 ? "" : deal.iLend ? " wants" : " offers"}
            </h2>
            {terms.description && <span>{terms.description}</span>}
          </div>
          {theirs.length > 0 ? (
            <Offer round={theirs[theirs.length - 1]} before={theirs[theirs.length - 2]} />
          ) : (
            <p>Hasn't answered yet.</p>
          )}
        </section>
        <Art name="shake-dry" className="sides-shake" />
        <section className={`side me ${myMove ? "dim" : ""}`}>
          <div className="side-head">
            <h2>{mine.length === 0 ? "You" : myStake}</h2>
          </div>
          {mine.length > 0 ? (
            <Offer round={mine[mine.length - 1]} before={mine[mine.length - 2]} />
          ) : (
            <p style={{ margin: "4px 0 0" }}>
              {deal.iLend ? "You'd be the one lending." : "You'd be the one paying it back."}
            </p>
          )}
          {ideas.length > 0 && (
            <div className="chip-list" style={{ marginTop: 14 }}>
              {ideas.map((idea) => (
                <button
                  key={idea.label}
                  type="button"
                  className="chip"
                  onClick={async () => {
                    await counterDeal(deal.id!, idea.terms);
                    onSend();
                  }}
                >
                  {idea.label}
                </button>
              ))}
            </div>
          )}
          <History deal={deal} name={name} />
          <div className="spacer" />
          <div className="stack">
            {myMove ? (
              <>
                <button
                  className="btn primary big block"
                  data-feel="deal"
                  onClick={() => acceptDeal(deal.id!)}
                >
                  Shake on it
                </button>
                <div className="btn-row">
                  <button className="btn paper" onClick={onCounter}>
                    Counter
                  </button>
                  <button
                    className="btn ink"
                    data-feel="nope"
                    onClick={async () => {
                      await declineDeal(deal.id!);
                      onSend();
                    }}
                  >
                    Walk away
                  </button>
                </div>
              </>
            ) : (
              <>
                {isInChat(deal) ? (
                  <>
                    <p className="hint">
                      It's in your chat in Messages. When {name} answers, tap the bubble there.
                    </p>
                    <button className="btn paper block" onClick={onSend}>
                      Send it as a link instead
                    </button>
                  </>
                ) : (
                  <>
                    <button className="btn primary big block" onClick={onSend}>
                      Send it to {name}
                    </button>
                    <p className="hint">
                      {name}'s answer comes back as a link. Open it here, or copy it and use + then
                      Open a link.
                    </p>
                  </>
                )}
              </>
            )}
            <button className="btn ghost" onClick={onDelete}>
              Delete negotiation
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

function ClosedDeal({
  deal,
  name,
  onSend,
  onDelete,
}: {
  deal: Deal;
  name: string;
  onSend: () => void;
  onDelete: () => void;
}) {
  const terms = currentTerms(deal);
  const agreed = deal.status === "agreed";
  const told = isInChat(deal);
  const amount = formatMoneyBrief(terms.amountCents, terms.currency);
  return (
    <div className={toneClass(agreed ? "go" : undefined)}>
      <Header title={name} back />
      <main className="app-main">
        <Hero
          net={agreed ? "Deal!" : "No deal"}
          sub={
            <>
              {deal.iLend ? `You lend ${name}` : `${name} lends you`} {amount}
              {terms.description ? ` for ${terms.description}` : ""}
              {agreed && (
                <>
                  <br />
                  {describeExtras(terms).join(", ")}
                </>
              )}
            </>
          }
        >
          {agreed && <Art name="shake" className="hero-art shaking" />}
        </Hero>
        {!agreed && (
          <div className="empty">
            <Art name="hands" className="faded" />
            <p>Nothing went on either tab.</p>
          </div>
        )}
        {deal.closedBy === "me" && !told && (
          <button className={`btn block ${agreed ? "primary big" : ""}`} onClick={onSend}>
            Let {name} know
          </button>
        )}
        {deal.closedBy === "me" && agreed && (
          <p className="hint">
            It's on your tab. It lands on {name}'s when{" "}
            {told ? "they tap your answer in Messages" : "you send this"}.
          </p>
        )}
        {agreed && deal.debtId !== undefined && (
          <Link className="btn block link-btn" to={`/debt/${deal.debtId}`}>
            See it on the tab
          </Link>
        )}
        <History deal={deal} name={name} />
        <button className="btn danger block" onClick={onDelete}>
          Delete negotiation
        </button>
      </main>
    </div>
  );
}
