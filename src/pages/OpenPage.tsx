import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Header } from "../components/Header";
import { Hero, toneClass, type Tone } from "../components/Hero";
import { IsItThem } from "../components/IsItThem";
import { PickItems, pickedNames } from "../components/PickItems";
import { SenderPicker, useSenderChoice } from "../components/SenderPicker";
import { NameForm } from "../components/NameForm";
import { ShareSheet } from "../components/ShareSheet";
import { db } from "../db/db";
import type { Debt, Payment, Person } from "../db/models";
import { receiveDeal } from "../features/deals/api";
import { comesFrom, findSender, linkSender, mySender } from "../features/identity";
import { acceptInvite, canConnect, finishMail, isConnected } from "../features/mail";
import {
  acceptPayment,
  findSharedDebt,
  paymentMessage,
  receiveClose,
  receivePaymentReply,
} from "../features/payments/shared";
import { useSettings } from "../features/settings";
import { receivePicks } from "../features/splits/api";
import { collectRooms, joinTrip, whoIsWho } from "../features/trips/shared";
import { paymentTold } from "../features/untold";
import { APP_NAME, APP_SCHEME } from "../lib/brand";
import { isNativePlatform, nativeExtras, visitorDevice } from "../lib/platform";
import { currentTerms, describeExtras, offerHeading } from "../lib/deal";
import { formatDate, formatMoney, formatMoneyBrief } from "../lib/format";
import {
  decodeMessage,
  type CloseMessage,
  type DealMessage,
  type FriendMessage,
  type NudgeMessage,
  type PaymentMessage,
  type PicksMessage,
  type Sender,
  type ShareMessage,
  type SplitMessage,
  type TripMessage,
} from "../lib/messages";
import { isShared } from "../lib/room";
import { firstName, sameFirstName } from "../lib/who";
import { Art } from "../components/Art";
import { feel } from "../lib/feel";
import { appStorePage } from "../lib/shareLink";

/** Where every link lands. Shows what it is and changes nothing until tapped. */
export function OpenPage() {
  const { code } = useParams();
  const message = useMemo(() => decodeMessage(code ?? ""), [code]);
  const settings = useSettings();
  const from = useLiveQuery(
    async () => ({ person: message ? await findSender(message.from) : undefined }),
    [message],
  );

  if (!settings || !from) return null;

  if (!message) {
    return (
      <Notice title="That link didn't work">
        It may have been cut off. Ask your friend to send it again.
      </Notice>
    );
  }
  if (message.from.uid === settings.myUid) {
    return (
      <Notice title="This one's yours">
        You made this link. Send it to your friend so they can open it.
      </Notice>
    );
  }
  if (from.person?.blocked) {
    return (
      <Notice title={`You blocked ${firstName(from.person.name)}`}>
        Nothing they send opens here. You can unblock them on their page.
      </Notice>
    );
  }
  return (
    <FromThem message={message}>
      <Opened message={message} />
    </FromThem>
  );
}

function Opened({ message }: { message: ShareMessage }) {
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
    case "friend":
      return <OpenInvite message={message} />;
    case "nudge":
      return <OpenNudge message={message} />;
    case "trip":
      return <OpenGroup message={message} />;
  }
}

/** For after I've done something about a message: if it came straight from a
 *  connected friend, it's no longer waiting on Home. */
function useDone() {
  const { code } = useParams();
  return () => finishMail(code!);
}

/** What a message is about, if it's something I have going with one friend. */
async function findOurs(message: ShareMessage) {
  if (message.kind === "deal") {
    const deal = await db.deals.where("uid").equals(message.dealUid).first();
    const friend = deal && (await db.people.get(deal.personId));
    if (!friend) return {};
    const { amountCents, currency, description } = currentTerms(deal);
    const what = `${formatMoneyBrief(amountCents, currency)}${description ? ` for ${description}` : ""}`;
    const name = firstName(friend.name);
    return {
      friend,
      path: `/deal/${deal.id}`,
      isAnswer: deal.status === "theirMove",
      about:
        deal.rounds[deal.rounds.length - 1].by === "them"
          ? `You and ${name} are working out ${what}.`
          : deal.iLend
            ? `You offered ${name} ${what}.`
            : `You asked ${name} for ${what}.`,
    };
  }
  if (message.kind === "payment" || message.kind === "close") {
    const debt = await findSharedDebt(message.debtUid);
    const friend = debt && (await db.people.get(debt.personId));
    if (!friend) return {};
    const name = firstName(friend.name);
    const what = debt.description ? ` for ${debt.description}` : "";
    return {
      friend,
      path: `/debt/${debt.id}`,
      about: debt.direction === "iOwe" ? `You owe ${name}${what}.` : `${name} owes you${what}.`,
    };
  }
  return {};
}

/** Links get tapped by whoever's in the chat. When this one is about something
 *  I have going with a friend but comes from a phone that isn't theirs, that
 *  gets settled before anything else is shown. */
function FromThem({ message, children }: { message: ShareMessage; children: React.ReactNode }) {
  const navigate = useNavigate();
  const { code } = useParams();
  const ours = useLiveQuery<
    Partial<{ friend: Person; path: string; about: string; isAnswer: boolean; sure: boolean }>
  >(async () => {
    const found = await findOurs(message);
    return { ...found, sure: !found.friend || (await comesFrom(found.friend, message.from)) };
  }, [code]);
  if (!ours) return null;
  const { friend } = ours;
  if (!friend || ours.sure) return children;
  return (
    <div className="app">
      <Header title={APP_NAME} />
      <main className="app-main">
        <IsItThem
          friend={friend.name}
          from={message.from}
          about={ours.about!}
          isAnswer={ours.isAnswer ?? false}
          onNo={() => navigate(ours.path!, { replace: true })}
          onYes={() => linkSender(friend.id!, message.from)}
        />
      </main>
    </div>
  );
}

function Frame({
  title,
  tone,
  answerable,
  appOnly,
  children,
}: {
  title: string;
  tone?: Tone;
  /** There's something to do here, so say it can be done on this device. */
  answerable?: boolean;
  /** Nothing to do here but take it to the app. */
  appOnly?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={toneClass(tone)}>
      <Header
        title={title}
        right={
          <Link className="btn ghost" to="/" replace>
            Home
          </Link>
        }
      />
      <main className="app-main">
        {children}
        <OpenInApp big={appOnly} />
        {answerable && !isNativePlatform() && <OtherDevices />}
      </main>
    </div>
  );
}

/** Links open in Safari even on a phone that has the app. This hands them over. */
function OpenInApp({ big }: { big?: boolean }) {
  const { code } = useParams();
  if (isNativePlatform() || visitorDevice() !== "iphone") return null;
  return (
    <a
      className={big ? "btn primary big block link-btn" : "btn ghost"}
      href={`${APP_SCHEME}://open/${code}`}
    >
      {big ? `Open it in ${APP_NAME}` : `Have the ${APP_NAME} app? Open it there`}
    </a>
  );
}

// Only computers need it.
const ScanToPhone = lazy(() => import("../components/ScanToPhone"));

/** A code only holds so much, and a long receipt is easier to scan sent again. */
const MAX_SCANNABLE = 1200;

function OtherDevices() {
  const device = visitorDevice();
  if (device === "computer" && location.href.length <= MAX_SCANNABLE) {
    return (
      <Suspense>
        <ScanToPhone />
      </Suspense>
    );
  }
  if (device !== "android") return null;
  return (
    <section className="card">
      <b>On Android? You're fine here</b>
      <p className="hint" style={{ margin: "4px 0 0" }}>
        {APP_NAME} is an iPhone app for now. Everything you need to answer works on this page.
      </p>
    </section>
  );
}

function Notice({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <Frame title={APP_NAME}>
      <div className="empty">
        <Art name="hands" />
        <h2>{title}</h2>
        {children && <p>{children}</p>}
      </div>
    </Frame>
  );
}

// ---------- Deals ----------

function OpenDeal({ message }: { message: DealMessage }) {
  const navigate = useNavigate();
  const settings = useSettings();
  const sender = useSenderChoice(message.from);
  const done = useDone();
  const [error, setError] = useState("");
  const { name } = message.from;
  const { terms } = message;

  if (!sender.ready) return null;

  async function open() {
    feel(message.action === "accept" ? "deal" : message.action === "decline" ? "nope" : "tap");
    const received = await receiveDeal(message, sender.resolve);
    if (received.ok) {
      await done();
      navigate(`/deal/${received.dealId}`, { replace: true });
    } else if (received.reason === "unknown") {
      setError(`This answers a deal that isn't on this phone. Ask ${name} to start a new one.`);
    } else {
      setError(`This doesn't match the latest offer here. Send ${name} a fresh one.`);
    }
  }

  const amount = formatMoneyBrief(terms.amountCents, terms.currency);
  const forWhat = terms.description ? ` for ${terms.description}` : "";
  const offer = message.action === "offer";
  const agreed = message.action === "accept";
  // Unless this phone has already said it belongs to whoever it's for, say so.
  const isFor =
    offer && message.to && !(settings?.myName && sameFirstName(settings.myName, message.to))
      ? message.to
      : undefined;
  return (
    <Frame title={APP_NAME} tone={offer ? "them" : agreed ? "go" : undefined} answerable={offer}>
      <Hero
        over={
          offer
            ? offerHeading(message)
            : agreed
              ? `${name} shook on it`
              : `${name} walked away`
        }
        net={offer ? amount : agreed ? "Deal!" : "No deal"}
        sub={
          <>
            {offer ? forWhat.trim() : `${amount}${forWhat}`}
            {message.action !== "decline" && (
              <>
                {(!offer || forWhat) && <br />}
                {describeExtras(terms).join(", ")}
              </>
            )}
          </>
        }
      >
        {message.note && <p className="say">{message.note}</p>}
        {(offer || agreed) && (
          <Art
            name={agreed ? "shake" : "shake-dry"}
            className={`hero-art ${agreed ? "shaking" : ""}`}
          />
        )}
      </Hero>
      {!sender.known && message.action === "offer" && (
        <SenderPicker from={message.from} choice={sender.choice} onChange={sender.setChoice} />
      )}
      {error && <p className="error">{error}</p>}
      <button className="btn primary big block" data-feel="none" onClick={open}>
        {message.action === "offer"
          ? isFor
            ? `Answer as ${isFor}`
            : "Answer"
          : message.action === "accept"
            ? "Put it on the tab"
            : "OK"}
      </button>
      {isFor && (
        <p className="hint" style={{ textAlign: "center" }}>
          Not {isFor}? Leave this one be, so it's still open for them.
        </p>
      )}
    </Frame>
  );
}

// ---------- Payments and forgiveness on debts we both have ----------

/** Look up the debt a link is about, and whether the sender is allowed to say
 *  this: only the person owed can confirm a payment or forgive the debt. */
function useSharedDebt(debtUid: string, senderMustBeOwed: boolean) {
  const result = useLiveQuery(async () => {
    const debt = await findSharedDebt(debtUid);
    return { debt, person: debt && (await db.people.get(debt.personId)) };
  }, [debtUid]);
  const debt = result?.debt;
  const { person } = result ?? {};
  return {
    loading: result === undefined,
    debt: debt && (debt.direction === "iOwe") === senderMustBeOwed ? debt : undefined,
    person,
    name: person ? firstName(person.name) : "",
  };
}

function MissingDebt({ from }: { from: string }) {
  return (
    <Notice title="That tab isn't on this phone">
      This link is about a debt you two agreed to somewhere else. Ask {from} to send you the debt
      first.
    </Notice>
  );
}

function OpenPayment({ message }: { message: PaymentMessage }) {
  const iAmOwed = message.action === "sent";
  const { loading, debt, person, name } = useSharedDebt(message.debtUid, !iAmOwed);
  const amount = formatMoney(message.amountCents, message.currency);
  const navigate = useNavigate();
  const done = useDone();

  if (loading) return null;
  if (!debt || debt.currency !== message.currency) return <MissingDebt from={message.from.name} />;

  if (iAmOwed) return <ConfirmPayment message={message} debt={debt} person={person!} />;

  const received = message.action === "received";
  return (
    <Frame title={APP_NAME} tone={received ? "go" : "them"}>
      <Hero
        over={received ? `${name} got your` : `${name} hasn't seen your`}
        net={amount}
        sub={received ? "You're good." : "Check that it went through."}
      >
        {received && <Art name="shake" className="hero-art shaking" />}
      </Hero>
      <button
        className="btn primary block"
        data-feel={received ? "paid" : "tap"}
        onClick={async () => {
          await receivePaymentReply(debt, message);
          await done();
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
  person,
}: {
  message: PaymentMessage;
  debt: Debt;
  person: Person;
}) {
  const name = firstName(person.name);
  const navigate = useNavigate();
  const done = useDone();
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
    <Frame title={APP_NAME} tone="me" answerable>
      <Hero
        over={`${name} says they sent you`}
        net={amount}
        sub={[
          debt.description && `for ${debt.description}`,
          message.note && `via ${message.note}`,
          formatDate(message.date),
        ]
          .filter(Boolean)
          .join(" · ")}
      />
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
            data-feel="paid"
            onClick={async () => {
              const payment = await acceptPayment(debt, message);
              if (!isConnected(person)) return setReply({ action: "received", payment });
              // They'll hear by themselves.
              await done();
              navigate(`/debt/${debt.id}`, { replace: true });
            }}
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
          to={person}
          message={(me) => paymentMessage(debt, reply.payment, me, reply.action)}
          onSent={() => {
            if (reply.action === "received") void paymentTold(reply.payment.id!);
            void done();
          }}
          onClose={() => {
            setReply(undefined);
            // Answered from Home, there's nothing left to do here.
            if (isConnected(person)) navigate("/", { replace: true });
          }}
        />
      )}
    </Frame>
  );
}

function OpenClose({ message }: { message: CloseMessage }) {
  const { loading, debt, name } = useSharedDebt(message.debtUid, true);
  const navigate = useNavigate();
  const done = useDone();
  if (loading) return null;
  if (!debt) return <MissingDebt from={message.from.name} />;
  const forgiven = message.status === "forgiven";
  return (
    <Frame title={APP_NAME} tone="go">
      <Hero
        over={name}
        net={forgiven ? "Forgave it" : "Called it even"}
        sub={
          debt.description ? `You're off the hook for ${debt.description}.` : "You're off the hook."
        }
      >
        <Art name="shake" className="hero-art shaking" />
      </Hero>
      <button
        className="btn primary block"
        data-feel="paid"
        onClick={async () => {
          await receiveClose(debt, message);
          await done();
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
  const [picks, setPicks] = useState<{ participantId: number; itemIds: string[] }>();
  const sender = useLiveQuery(() => findSender(message.from), [message.from.uid]);
  const done = useDone();
  const from = message.from.name;

  return (
    <Frame title={message.title} tone="them" answerable>
      <PickItems
        message={message}
        myName={settings?.myName}
        onSend={(participantId, itemIds) => setPicks({ participantId, itemIds })}
      />
      {picks && (
        <ShareSheet
          title={`Send to ${from}`}
          hint={`Opening it fills in your part of ${from}'s receipt.`}
          text={`My stuff from ${message.title}: ${pickedNames(message, picks.itemIds)}`}
          message={(me: Sender): PicksMessage => ({
            kind: "picks",
            splitUid: message.splitUid,
            from: me,
            ...picks,
          })}
          to={sender}
          onSent={() => void done()}
          onClose={() => setPicks(undefined)}
        />
      )}
    </Frame>
  );
}

function OpenPicks({ message }: { message: PicksMessage }) {
  const navigate = useNavigate();
  const done = useDone();
  const [error, setError] = useState("");
  const result = useLiveQuery(
    async () => ({ split: await db.splits.where("uid").equals(message.splitUid).first() }),
    [message.splitUid],
  );
  if (!result) return null;
  if (!result.split) {
    return (
      <Notice title="That receipt isn't on this phone">
        These picks go with a receipt that was deleted or lives on another phone.
      </Notice>
    );
  }
  const items = result.split.items.filter((i) => message.itemIds.includes(i.id));

  async function apply() {
    try {
      const id = await receivePicks(message);
      await done();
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

// ---------- Connecting ----------

/** An invite to skip the links from now on. Takes the app: the website has no
 *  inbox to offer. */
function OpenInvite({ message }: { message: FriendMessage }) {
  const navigate = useNavigate();
  const settings = useSettings();
  const sender = useSenderChoice(message.from);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { name } = message.from;
  if (!sender.ready || !settings) return null;

  const isFor =
    message.to && !(settings.myName && sameFirstName(settings.myName, message.to))
      ? message.to
      : undefined;
  const store = appStorePage();

  async function connect() {
    setBusy(true);
    setError("");
    try {
      const known = sender.choice === null ? undefined : await db.people.get(sender.choice);
      const personId = await acceptInvite(message, known?.name ?? name, sender.resolve);
      feel("deal");
      navigate(`/person/${personId}`, { replace: true });
      void nativeExtras()?.mail.askForAlerts();
      // They may be waiting to get into a group of mine.
      void collectRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : "iCloud didn't answer. Try again.");
      setBusy(false);
    }
  }

  return (
    <Frame title={APP_NAME} tone="go" appOnly answerable={visitorDevice() === "computer"}>
      <Hero
        over={`${name} wants to`}
        net="Connect"
        sub="Offers, payments and nudges go straight to each other's app. Nothing goes on a tab until you both agree."
      >
        <Art name="shake-dry" className="hero-art" />
      </Hero>
      {!canConnect() ? (
        <>
          <p className="hint" style={{ textAlign: "center" }}>
            Connecting works in the {APP_NAME} iPhone app. Links keep working either way.
          </p>
          {store && visitorDevice() === "iphone" && (
            <a className="btn block link-btn" href={store}>
              Get it on the App Store
            </a>
          )}
        </>
      ) : !mySender(settings) ? (
        <section className="card">
          <NameForm />
        </section>
      ) : (
        <>
          {!sender.known && (
            <SenderPicker from={message.from} choice={sender.choice} onChange={sender.setChoice} />
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button
            className="btn ink big block"
            data-feel="none"
            disabled={busy}
            onClick={connect}
          >
            {busy ? "Connecting…" : `Connect with ${name}`}
          </button>
          {isFor && (
            <p className="hint" style={{ textAlign: "center" }}>
              This one's for {isFor}. If that's not you, leave it be: it only works once.
            </p>
          )}
        </>
      )}
    </Frame>
  );
}

/** A connected friend wants me in their group. Nothing of it is on this phone
 *  until I say yes. */
function OpenGroup({ message }: { message: TripMessage }) {
  const navigate = useNavigate();
  const done = useDone();
  const [same, setSame] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const found = useLiveQuery(async () => {
    const sender = await findSender(message.from);
    const mine = await db.trips.where("uid").equals(message.tripUid).first();
    return { sender, mine, others: sender ? await whoIsWho(message, sender) : [] };
  }, [message]);
  if (!found) return null;

  const { sender, mine, others } = found;
  const name = firstName(sender?.name ?? message.from.name);
  if (mine && isShared(mine)) {
    return (
      <Notice title="You're already in">
        <Link className="btn primary link-btn" to={`/group/${mine.id}`} replace>
          Open {mine.name}
        </Link>
      </Notice>
    );
  }

  async function join() {
    setBusy(true);
    setError("");
    try {
      const picked = others.flatMap((o) => (o.maybe && same.has(o.mid) ? [[o.mid, o.maybe.id!] as const] : []));
      const id = await joinTrip(message, sender!, new Map(picked));
      await done();
      feel("deal");
      navigate(`/group/${id}`, { replace: true });
      void nativeExtras()?.mail.askForAlerts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "iCloud didn't answer. Try again.");
      setBusy(false);
    }
  }

  const toggle = (mid: string) =>
    setSame((now) => {
      const next = new Set(now);
      if (!next.delete(mid)) next.add(mid);
      return next;
    });

  return (
    <Frame title={APP_NAME} tone="go" appOnly>
      <Hero
        over={`${name} added you to`}
        net={message.name}
        sub="Everyone in it adds what they paid for, and it works out who owes who."
      >
        <Art name="hands" className="hero-art small" />
      </Hero>
      {!isConnected(sender) ? (
        <p className="hint" style={{ textAlign: "center" }}>
          {canConnect()
            ? `Connect with ${name} first, and ask for a new invite.`
            : `Shared groups are in the ${APP_NAME} iPhone app.`}
        </p>
      ) : (
        <>
          <div className="section-title">Who's in it</div>
          <div className="list">
            {others.map(({ mid, name: called, person, maybe }) => (
              <div className="row still" key={mid}>
                <span className="avatar">{called[0]?.toUpperCase()}</span>
                <span className="grow">
                  <span className="title">{person?.name ?? called}</span>
                  <br />
                  <span className="meta">
                    {person
                      ? "On your list already"
                      : maybe
                        ? `Is that your ${maybe.name}?`
                        : "New to you"}
                  </span>
                </span>
                {maybe && (
                  <button
                    type="button"
                    className={`chip ${same.has(mid) ? "active" : ""}`}
                    aria-pressed={same.has(mid)}
                    onClick={() => toggle(mid)}
                  >
                    {same.has(mid) ? "Same one" : "Yes, same"}
                  </button>
                )}
              </div>
            ))}
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="stack">
            <button className="btn ink big block" data-feel="none" disabled={busy} onClick={join}>
              {busy ? "Going in…" : "I'm in"}
            </button>
            <button
              className="btn ghost"
              data-feel="nope"
              disabled={busy}
              onClick={async () => {
                await done();
                navigate("/", { replace: true });
              }}
            >
              No thanks
            </button>
          </div>
          <p className="hint" style={{ textAlign: "center" }}>
            Everyone in the group sees what you add. Your other tabs stay between you and each
            friend.
          </p>
        </>
      )}
    </Frame>
  );
}

/** Nudges go to connected friends, who see them on Home. */
function OpenNudge({ message }: { message: NudgeMessage }) {
  return <Notice title={`${message.from.name} says`}>{message.text}</Notice>;
}
