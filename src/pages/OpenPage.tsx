import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Header } from "../components/Header";
import { SenderPicker, useSenderChoice } from "../components/SenderPicker";
import { ShareSheet } from "../components/ShareSheet";
import { db } from "../db/db";
import type { Debt, Payment } from "../db/models";
import { receiveDeal } from "../features/deals/api";
import {
  acceptPayment,
  findSharedDebt,
  paymentMessage,
  receiveClose,
  receivePaymentReply,
} from "../features/payments/shared";
import { usePerson } from "../features/people/api";
import { useSettings } from "../features/settings";
import { receivePicks } from "../features/splits/api";
import { APP_NAME } from "../lib/brand";
import { describeTerms } from "../lib/deal";
import { formatDate, formatMoney } from "../lib/format";
import {
  decodeMessage,
  type CloseMessage,
  type DealMessage,
  type PaymentMessage,
  type PicksMessage,
  type SplitMessage,
} from "../lib/messages";
import { picksCeilingCents, splitTotalCents } from "../lib/split";

/** Where every link lands. Shows what it is and changes nothing until tapped. */
export function OpenPage() {
  const { code } = useParams();
  const message = useMemo(() => decodeMessage(code ?? ""), [code]);
  const settings = useSettings();

  if (!settings) return null;

  if (!message) {
    return (
      <Notice emoji="🤔" title="That link didn't work">
        It may have been cut off. Ask your friend to send it again.
      </Notice>
    );
  }
  if (message.from.uid === settings.myUid) {
    return (
      <Notice emoji="📤" title="This one's yours">
        You made this link. Send it to your friend so they can open it.
      </Notice>
    );
  }
  switch (message.kind) {
    case "deal":
      return <OpenDeal message={message} />;
    case "split":
      return <OpenSplit message={message} />;
    case "picks":
      return <OpenPicks message={message} />;
    case "payment":
      return <OpenPayment message={message} />;
    case "close":
      return <OpenClose message={message} />;
  }
}

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="app">
      <Header
        title={title}
        right={
          <Link className="btn ghost" to="/" replace>
            Home
          </Link>
        }
      />
      <main className="app-main">{children}</main>
    </div>
  );
}

function Notice({
  emoji,
  title,
  children,
}: {
  emoji: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <Frame title={APP_NAME}>
      <div className="empty">
        <div className="big">{emoji}</div>
        <h2 style={{ color: "var(--text)" }}>{title}</h2>
        {children && <p>{children}</p>}
      </div>
    </Frame>
  );
}

// ---------- Deals ----------

function OpenDeal({ message }: { message: DealMessage }) {
  const navigate = useNavigate();
  const sender = useSenderChoice(message.from);
  const [error, setError] = useState("");
  const { name } = message.from;
  const { terms } = message;

  if (!sender.ready) return null;

  const headline = {
    offer:
      message.round > 1
        ? `${name} countered`
        : message.senderLends
          ? `${name} can spot you`
          : `${name} wants to borrow`,
    accept: `${name} said yes 🤝`,
    decline: `${name} passed`,
  }[message.action];

  async function open() {
    const received = await receiveDeal(message, await sender.resolve());
    if (received.ok) {
      navigate(`/deal/${received.dealId}`, { replace: true });
    } else if (received.reason === "unknown") {
      setError(`This answers a deal that isn't on this phone. Ask ${name} to start a new one.`);
    } else {
      setError(`This doesn't match the latest offer here. Send ${name} a fresh one.`);
    }
  }

  return (
    <Frame title={APP_NAME}>
      <section className="card summary-card">
        <div className="sub" style={{ marginTop: 0 }}>
          {headline}
        </div>
        <div className="net">{formatMoney(terms.amountCents, terms.currency)}</div>
        {terms.description && <div className="sub">for {terms.description}</div>}
        {message.action !== "decline" && (
          <p style={{ marginBottom: 0 }}>{describeTerms(terms).slice(1).join(" · ")}</p>
        )}
        {message.note && <p style={{ marginBottom: 0 }}>“{message.note}”</p>}
      </section>
      {!sender.known && message.action === "offer" && (
        <SenderPicker from={message.from} choice={sender.choice} onChange={sender.setChoice} />
      )}
      {error && <p className="error">{error}</p>}
      <button className="btn primary block" onClick={open}>
        {message.action === "offer"
          ? "Answer"
          : message.action === "accept"
            ? "Put it on the tab"
            : "OK"}
      </button>
    </Frame>
  );
}

// ---------- Payments and forgiveness on debts we both have ----------

/** Look up the debt a link is about, and whether the sender is allowed to say
 *  this: only the person owed can confirm a payment or forgive the debt. */
function useSharedDebt(debtUid: string, senderMustBeOwed: boolean) {
  const result = useLiveQuery(
    async () => ({ debt: await findSharedDebt(debtUid) }),
    [debtUid],
  );
  const person = usePerson(result?.debt?.personId);
  const debt = result?.debt;
  return {
    loading: result === undefined || (debt !== undefined && person === undefined),
    debt:
      debt && (debt.direction === "iOwe") === senderMustBeOwed ? debt : undefined,
    name: person?.name.split(/\s+/)[0] ?? "",
  };
}

function MissingDebt({ from }: { from: string }) {
  return (
    <Notice emoji="🔍" title="That tab isn't on this phone">
      This link is about a debt you two agreed to somewhere else. Ask {from} to send you the debt
      first.
    </Notice>
  );
}

function OpenPayment({ message }: { message: PaymentMessage }) {
  const iAmOwed = message.action === "sent";
  const { loading, debt, name } = useSharedDebt(message.debtUid, !iAmOwed);
  const amount = formatMoney(message.amountCents, message.currency);
  const navigate = useNavigate();

  if (loading) return null;
  if (!debt || debt.currency !== message.currency) return <MissingDebt from={message.from.name} />;

  if (iAmOwed) return <ConfirmPayment message={message} debt={debt} name={name} />;

  const received = message.action === "received";
  return (
    <Frame title={APP_NAME}>
      <div className="empty">
        <div className="big">{received ? "🎉" : "👀"}</div>
        <h2 style={{ color: "var(--text)" }}>
          {received ? `${name} got your ${amount}` : `${name} hasn't seen your ${amount} yet`}
        </h2>
        {!received && <p>Check that it went through.</p>}
      </div>
      <button
        className="btn primary block"
        onClick={async () => {
          await receivePaymentReply(debt, message);
          navigate(`/debt/${debt.id}`, { replace: true });
        }}
      >
        {received ? "Take it off the tab" : "Open the tab"}
      </button>
    </Frame>
  );
}

function ConfirmPayment({
  message,
  debt,
  name,
}: {
  message: PaymentMessage;
  debt: Debt;
  name: string;
}) {
  const existing = useLiveQuery(
    () => db.payments.where("uid").equals(message.paymentUid).first(),
    [message.paymentUid],
  );
  const [reply, setReply] = useState<{ action: "received" | "unseen"; payment: Payment }>();
  const amount = formatMoney(message.amountCents, message.currency);
  // For "not yet" there's nothing to record; the reply just echoes theirs.
  const echo: Payment = {
    debtId: debt.id!,
    uid: message.paymentUid,
    amountCents: message.amountCents,
    date: message.date,
    note: message.note,
    createdAt: message.date,
  };

  return (
    <Frame title={APP_NAME}>
      <section className="card summary-card">
        <div className="sub" style={{ marginTop: 0 }}>
          {name} says they sent you
        </div>
        <div className="net pos">{amount}</div>
        <div className="sub">
          {[
            debt.description && `for ${debt.description}`,
            message.note && `via ${message.note}`,
            formatDate(message.date),
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </section>
      {existing ? (
        <>
          <p className="hint" style={{ textAlign: "center" }}>
            It's off the tab on your phone. Let {name} know so it comes off theirs.
          </p>
          <button
            className="btn primary block"
            onClick={() => setReply({ action: "received", payment: existing })}
          >
            Tell {name} you got it
          </button>
          <Link className="btn block link-btn" to={`/debt/${debt.id}`} replace>
            Open the tab
          </Link>
        </>
      ) : (
        <>
          <button
            className="btn primary block"
            onClick={async () =>
              setReply({ action: "received", payment: await acceptPayment(debt, message) })
            }
          >
            Got it
          </button>
          <button
            className="btn block"
            onClick={() => setReply({ action: "unseen", payment: echo })}
          >
            Not yet
          </button>
        </>
      )}
      {reply && (
        <ShareSheet
          title={`Tell ${name}`}
          hint={
            reply.action === "received"
              ? `Opening it takes ${amount} off ${name}'s copy too.`
              : `${name}'s copy will show it still hasn't arrived.`
          }
          text={
            reply.action === "received"
              ? `Got your ${amount}, thank you! 🙌`
              : `Hmm, I don't see the ${amount} yet. Can you double-check?`
          }
          message={(me) => paymentMessage(debt, reply.payment, me, reply.action)}
          onClose={() => setReply(undefined)}
        />
      )}
    </Frame>
  );
}

function OpenClose({ message }: { message: CloseMessage }) {
  const { loading, debt, name } = useSharedDebt(message.debtUid, true);
  const navigate = useNavigate();
  if (loading) return null;
  if (!debt) return <MissingDebt from={message.from.name} />;
  const forgiven = message.status === "forgiven";
  return (
    <Frame title={APP_NAME}>
      <div className="empty">
        <div className="big">{forgiven ? "⛓️‍💥" : "🤝"}</div>
        <h2 style={{ color: "var(--text)" }}>
          {forgiven ? `${name} forgave it` : `${name} called it even`}
        </h2>
        <p>
          {debt.description ? `You're off the hook for ${debt.description}.` : "You're off the hook."}
        </p>
      </div>
      <button
        className="btn primary block"
        onClick={async () => {
          await receiveClose(debt, message);
          navigate(`/debt/${debt.id}`, { replace: true });
        }}
      >
        Clear it from my tab
      </button>
    </Frame>
  );
}

// ---------- Split receipts ----------

/** What a friend sees: no app or account needed, just tap what you had. */
function OpenSplit({ message }: { message: SplitMessage }) {
  const settings = useSettings();
  const guests = message.people.filter((p) => p.id !== 0);
  const [who, setWho] = useState<number | undefined>(
    () =>
      (guests.length === 1
        ? guests[0]
        : guests.find((p) => p.name.toLowerCase() === settings?.myName?.toLowerCase())
      )?.id,
  );
  const [picked, setPicked] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const money = (cents: number) => formatMoney(cents, message.currency);

  const toggle = (id: string) =>
    setPicked((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));

  return (
    <Frame title={message.title}>
      <p className="hint">
        {message.from.name} is splitting {money(splitTotalCents(message))} from{" "}
        {formatDate(message.date)}. Tap everything you had, including anything you shared.
      </p>
      {guests.length > 1 && (
        <section className="card">
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Which one are you?</label>
            <div className="chip-list">
              {guests.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  className={`chip ${who === p.id ? "active" : ""}`}
                  aria-pressed={who === p.id}
                  onClick={() => setWho(p.id)}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}
      <div className="list">
        {message.items.map((item) => (
          <button
            type="button"
            key={item.id}
            className="pick"
            aria-pressed={picked.includes(item.id)}
            onClick={() => toggle(item.id)}
          >
            <span className="tick" aria-hidden="true">
              {picked.includes(item.id) ? "✓" : ""}
            </span>
            <span style={{ flex: 1 }}>{item.description}</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>{money(item.amountCents)}</span>
          </button>
        ))}
      </div>
      <section className="card">
        <div className="line" style={{ fontWeight: 700 }}>
          <span>You, at most</span>
          <span>{money(picksCeilingCents(message, picked))}</span>
        </div>
        <p className="hint">With your part of tax and tip. Shared items get split, so it may be less.</p>
      </section>
      <button
        className="btn primary block"
        disabled={who === undefined || picked.length === 0}
        onClick={() => setSending(true)}
      >
        Send my picks to {message.from.name}
      </button>
      {who === undefined && <p className="hint">Say which one you are first.</p>}
      {sending && who !== undefined && (
        <ShareSheet
          title={`Send to ${message.from.name}`}
          hint={`Opening it fills in your part of ${message.from.name}'s receipt.`}
          text={`My stuff from ${message.title}: ${message.items
            .filter((i) => picked.includes(i.id))
            .map((i) => i.description)
            .join(", ")}`}
          message={(me): PicksMessage => ({
            kind: "picks",
            splitUid: message.splitUid,
            from: me,
            participantId: who,
            itemIds: picked,
          })}
          onClose={() => setSending(false)}
        />
      )}
    </Frame>
  );
}

function OpenPicks({ message }: { message: PicksMessage }) {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const result = useLiveQuery(
    async () => ({ split: await db.splits.where("uid").equals(message.splitUid).first() }),
    [message.splitUid],
  );
  if (!result) return null;
  if (!result.split) {
    return (
      <Notice emoji="🔍" title="That receipt isn't on this phone">
        These picks go with a receipt that was deleted or lives on another phone.
      </Notice>
    );
  }
  const items = result.split.items.filter((i) => message.itemIds.includes(i.id));

  async function apply() {
    try {
      const id = await receivePicks(message);
      navigate(`/split/${id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add their picks.");
    }
  }

  return (
    <Frame title={result.split.title || "Receipt"}>
      <section className="card">
        <div className="section-title">{message.from.name} had</div>
        {items.map((item) => (
          <div className="line" key={item.id}>
            <span>{item.description || "Item"}</span>
            <span>{formatMoney(item.amountCents, result.split!.currency)}</span>
          </div>
        ))}
      </section>
      {error && <p className="error">{error}</p>}
      <button className="btn primary block" onClick={apply}>
        Add to the receipt
      </button>
    </Frame>
  );
}
