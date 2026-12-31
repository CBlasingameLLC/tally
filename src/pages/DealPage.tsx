import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { DealTermsForm } from "../components/DealTermsForm";
import { Header } from "../components/Header";
import { Hero, toneClass } from "../components/Hero";
import { Modal } from "../components/Modal";
import { Offer } from "../components/Offer";
import { DealSheet } from "../components/TellSheets";
import type { Deal } from "../db/models";
import {
  acceptDeal,
  canUndoDeal,
  counterDeal,
  declineDeal,
  deleteDeal,
  undoDeal,
  useDeal,
} from "../features/deals/api";
import { useOnItsWay } from "../features/courier";
import { isConnected } from "../features/mail";
import { usePerson } from "../features/people/api";
import {
  counterIdeas,
  currentTerms,
  describeChanges,
  describeExtras,
  describeTerms,
  isInChat,
} from "../lib/deal";
import { formatMoneyBrief } from "../lib/format";
import { Art } from "../components/Art";
import { feel } from "../lib/feel";
import { firstName } from "../lib/who";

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
  const [leaving, setLeaving] = useState(false);
  const canUndo = useLiveQuery(async () => !!deal && canUndoDeal(deal), [deal]) ?? false;
  const straight = isConnected(person);
  const onItsWay = useOnItsWay(
    deal?.untold && person ? { kind: "deal", deal, person, canUndo } : undefined,
  );
  // "1" follows a move, which a connected friend gets without asking. "again"
  // is asking.
  const sending = params.get("send") === "again" || (params.has("send") && !straight);
  const setSending = (send?: "1" | "again") => setParams(send ? { send } : {}, { replace: true });

  if (!deal || !person) return null;
  const name = firstName(person.name);
  const canSend =
    deal.status === "theirMove" || (deal.status !== "myMove" && deal.closedBy === "me");

  async function remove() {
    if (!confirm("Delete this negotiation? Anything already on the tab stays.")) return;
    feel("trash");
    await deleteDeal(deal!.id!);
    navigate("/", { replace: true });
  }

  const undo = canUndo ? () => void undoDeal(deal.id!) : undefined;
  const over = deal.status === "agreed" || deal.status === "declined";
  return (
    <>
      {over ? (
        <ClosedDeal
          deal={deal}
          name={name}
          straight={straight}
          onItsWay={onItsWay}
          onSend={() => setSending("again")}
          onUndo={undo}
          onDelete={remove}
        />
      ) : (
        <Table
          deal={deal}
          name={name}
          onCounter={() => setCountering(true)}
          onLeave={() => setLeaving(true)}
          straight={straight}
          onItsWay={onItsWay}
          onCountered={() => setSending("1")}
          onSend={() => setSending("again")}
          onUndo={undo}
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
              setSending("1");
            }}
          />
        </Modal>
      )}
      {sending && canSend && (
        <DealSheet deal={deal} person={person} onClose={() => setSending()} />
      )}
      {leaving && deal.status === "myMove" && (
        <Modal title="Walk away?" onClose={() => setLeaving(false)}>
          <div className="stack">
            <p style={{ margin: 0 }}>
              {name} hears "no deal" and nothing goes on either tab.{" "}
              {straight
                ? "You'll have a few seconds to change your mind."
                : "Until you send it, you can still change your mind."}
            </p>
            <button
              className="btn ink block"
              data-feel="nope"
              onClick={async () => {
                await declineDeal(deal.id!);
                setLeaving(false);
                setSending("1");
              }}
            >
              Walk away and tell {name}
            </button>
            <button
              className="btn primary block"
              onClick={() => {
                setLeaving(false);
                setCountering(true);
              }}
            >
              Counter instead
            </button>
            <button className="btn block" data-feel="close" onClick={() => setLeaving(false)}>
              Keep thinking
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Still haggling: their side on top, mine below, hands reaching between. */
function Table({
  deal,
  name,
  straight,
  onItsWay,
  onCounter,
  onCountered,
  onLeave,
  onSend,
  onUndo,
  onDelete,
}: {
  deal: Deal;
  name: string;
  /** We're connected, so there's no sending to do and no link to wait for. */
  straight: boolean;
  onItsWay: boolean;
  onCounter: () => void;
  /** A one-tap counter was made. */
  onCountered: () => void;
  onLeave: () => void;
  onSend: () => void;
  /** Take back a counter that hasn't gone out. */
  onUndo?: () => void;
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
  const unsent = deal.untold && !onItsWay;

  return (
    <div className="app tone-them">
      <Header
        title={myMove ? "Your move" : unsent ? "Not sent yet" : `Waiting on ${name}`}
        back
      />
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
            <p>{unsent ? "Hasn't seen this yet." : "Hasn't answered yet."}</p>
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
                    onCountered();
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
                  <button className="btn ink" onClick={onLeave}>
                    Walk away
                  </button>
                </div>
              </>
            ) : (
              <>
                {onItsWay || (straight && !unsent) ? (
                  <p className="hint">
                    {onItsWay
                      ? `It lands on ${name}'s phone in a moment.`
                      : `It's on ${name}'s phone. You'll see the answer here.`}
                  </p>
                ) : isInChat(deal) ? (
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
                      {unsent ? `Send it to ${name}` : `Send it to ${name} again`}
                    </button>
                    {onUndo && (
                      <button className="btn paper block" data-feel="trash" onClick={onUndo}>
                        Take it back
                      </button>
                    )}
                    {!straight && (
                      <p className="hint">
                        {name}'s answer comes back as a link. Open it here, or copy it and use +
                        then Open a link.
                      </p>
                    )}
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
  straight,
  onItsWay,
  onSend,
  onUndo,
  onDelete,
}: {
  deal: Deal;
  name: string;
  straight: boolean;
  onItsWay: boolean;
  onSend: () => void;
  onUndo?: () => void;
  onDelete: () => void;
}) {
  const terms = currentTerms(deal);
  const agreed = deal.status === "agreed";
  const told = isInChat(deal);
  const unsent = deal.untold && !onItsWay;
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
        {deal.closedBy === "me" && !told && (unsent || !straight) && (
          <button className={`btn block ${unsent ? "primary big" : ""}`} onClick={onSend}>
            {unsent ? `Tell ${name}` : `Tell ${name} again`}
          </button>
        )}
        {deal.closedBy === "me" && straight && !unsent && (
          <p className="hint">
            {onItsWay
              ? `${name} hears about it in a moment.`
              : agreed
                ? `It's on your tab and on ${name}'s.`
                : `${name} knows.`}
          </p>
        )}
        {deal.closedBy === "me" && (unsent || (agreed && !straight)) && (
          <p className="hint">
            {unsent
              ? agreed
                ? `It's only on your tab. It lands on ${name}'s when you send this.`
                : `${name} doesn't know yet. Their phone still says it's waiting on you.`
              : `It's on your tab. It lands on ${name}'s when they tap ${
                  told ? "your answer in Messages" : "what you sent"
                }.`}
          </p>
        )}
        {onUndo && (
          <button className="btn block" data-feel="trash" onClick={onUndo}>
            Undo, I'm still thinking
          </button>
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
