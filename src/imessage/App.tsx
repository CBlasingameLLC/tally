import { useCallback, useEffect, useRef, useState } from "react";
import { DealTermsForm } from "../components/DealTermsForm";
import { balanceTone, Hero, toneClass, type Tone } from "../components/Hero";
import { Icon } from "../components/Icon";
import { Offer } from "../components/Offer";
import { PickItems, pickedNames } from "../components/PickItems";
import type { DealTerms } from "../db/models";
import { APP_NAME } from "../lib/brand";
import {
  EMPTY_SNAPSHOT,
  knownDebts,
  knownPerson,
  MAX_CHAT_URL,
  mixedUpWith,
  samePerson,
  type ChatDebt,
  type ChatPerson,
} from "../lib/chat";
import { counterIdeas, describeExtras } from "../lib/deal";
import { formatMoney, formatMoneyBrief, parseMoneyToCents } from "../lib/format";
import {
  decodeMessage,
  fitsBubble,
  type BubbleMessage,
  encodeMessage,
  findEncoded,
  type DealMessage,
  type PaymentMessage,
  type PicksMessage,
  type Sender,
  type SplitMessage,
} from "../lib/messages";
import { buildNudge, NUDGE_TONES, nudgeCount, type NudgeTone } from "../lib/nudge";
import { payLines } from "../lib/payLinks";
import { shareLine } from "../lib/shareLink";
import { newUid } from "../lib/uid";
import { firstName, sameFirstName } from "../lib/who";
import { bubbleWords, drawBubble } from "./bubble";
import {
  host,
  parse,
  type ChatEvent,
  type ChatMemory,
  type HostStart,
  type Snapshot,
} from "./host";
import { smooth } from "../lib/smooth";
import { Segmented } from "../components/Segmented";
import { Art } from "../components/Art";
import { IsItThem } from "../components/IsItThem";

/** Everything a screen can do, once the pieces are in place. */
interface Chat {
  snapshot: Snapshot;
  group: boolean;
  waiting: ChatEvent[];
  debts: ChatDebt[];
  /** Whoever this chat is with, once I've said. Never set in a group. */
  person?: ChatPerson;
  setPerson: (person: ChatPerson | undefined) => void;
  /** Runs once there's a name to put on what's sent, asking for it if needed. */
  asMe: (then: (me: Sender) => void) => void;
  /** Put a bubble in the text field. `about` is the message it answers. */
  send: (message: BubbleMessage, to: ChatPerson, about?: BubbleMessage) => Promise<void>;
  /** Accept what they told me, without saying anything back. `answering` is my
   *  own message it replies to, in case the app never heard I sent it. */
  take: (message: BubbleMessage, note: string, answering?: BubbleMessage) => Promise<void>;
  say: (text: string) => Promise<void>;
  /** Write down something I sent, unless it's already waiting. */
  note: (message: BubbleMessage, to: ChatPerson) => Promise<void>;
}

function useHost() {
  const [start, setStart] = useState<HostStart & { taps: number }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    window.onHost = (now) => setStart((s) => ({ ...now, taps: (s?.taps ?? 0) + 1 }));
    host.load().then(
      (loaded) => setStart({ ...loaded, taps: 0 }),
      () => setFailed(true),
    );
    return () => {
      window.onHost = undefined;
    };
  }, []);
  return { start, failed };
}

export function ChatApp() {
  const { start, failed } = useHost();
  if (failed) return <p className="empty">This part of {APP_NAME} only works inside Messages.</p>;
  if (!start) return null;
  // Tapping a bubble, even the same one again, is a fresh start.
  return <Conversation key={start.taps} start={start} />;
}

function Conversation({ start }: { start: HostStart }) {
  // Over the empty one, in case an older version of the app wrote it.
  const [snapshot] = useState(() => ({
    ...EMPTY_SNAPSHOT,
    ...parse<Partial<Snapshot>>(start.snapshot, {}),
  }));
  const [memory, setMemory] = useState(() => parse<ChatMemory>(start.memory, { people: {} }));
  const [waiting, setWaiting] = useState(() =>
    start.waiting.map((json) => parse<ChatEvent | null>(json, null)).filter((e) => e !== null),
  );
  const [asking, setAsking] = useState<((me: Sender) => void) | null>(null);
  const [done, setDone] = useState<string>();
  const inTextField = useRef<ChatEvent[]>([]);
  const [error, setError] = useState("");
  const [left, setLeft] = useState(false);
  /** Who I've said the open bubble is really from. */
  const [vouched, setVouched] = useState<ChatPerson>();

  useEffect(() => {
    window.onSent = () => {
      const sent = inTextField.current;
      inTextField.current = [];
      setWaiting((prev) => [...prev, ...sent]);
      setDone("Sent. It's in the chat.");
    };
    return () => {
      window.onSent = undefined;
    };
  }, []);

  const me = snapshot.me ?? memory.me;
  const code = left ? undefined : findEncoded(start.selected);
  const decoded = code ? decodeMessage(code) : null;
  const message = decoded && fitsBubble(decoded) ? decoded : null;
  const person = start.group ? undefined : memory.people[start.chat];

  const remember = useCallback((next: ChatMemory) => {
    setMemory(next);
    void host.remember(next);
  }, []);

  const event = (dir: ChatEvent["dir"], m: BubbleMessage, with_: ChatPerson): ChatEvent => ({
    id: newUid(),
    dir,
    code: encodeMessage(m),
    person: with_,
  });

  const chat: Chat = {
    snapshot,
    group: start.group,
    waiting,
    debts: knownDebts(snapshot, waiting),
    person,
    setPerson: (p) => {
      const people = { ...memory.people };
      if (p) people[start.chat] = p;
      else delete people[start.chat];
      remember({ ...memory, people });
    },
    asMe: (then) => {
      if (me) then(me);
      else {
        void host.expand();
        setAsking(() => then);
      }
    },
    send: async (outgoing, to, about) => {
      const words = bubbleWords(
        outgoing,
        outgoing.kind === "picks" && about?.kind === "split"
          ? pickedNames(about, outgoing.itemIds)
          : "",
      );
      const url = shareLine(outgoing);
      if (url.length > MAX_CHAT_URL) {
        setError(`That's too long for one bubble. Send it as a link from ${APP_NAME} instead.`);
        return;
      }
      const events = [...(about ? [event("in", about, to)] : []), event("out", outgoing, to)];
      try {
        await host.send({
          url,
          image: await drawBubble(words),
          caption: words.caption,
          subcaption: words.subcaption,
          summary: words.summary,
          // Several friends answer one receipt, so their picks sit beside it.
          reply: about !== undefined && outgoing.kind !== "picks",
          events,
        });
        inTextField.current = events;
        setError("");
        setDone("Press send in the chat and it's official.");
        await host.collapse();
      } catch {
        setError("Messages wouldn't take that. Try again.");
      }
    },
    take: async (incoming, note, answering) => {
      const from = senderOf(incoming);
      const events = [
        ...(answering ? [event("out", answering, from)] : []),
        event("in", incoming, from),
      ];
      await host.enqueue(events);
      setWaiting((prev) => [...prev, ...events]);
      setDone(note);
    },
    note: async (sent, to) => {
      const code = encodeMessage(sent);
      if (waiting.some((e) => e.code === code)) return;
      const events = [event("out", sent, to)];
      await host.enqueue(events);
      setWaiting((prev) => [...prev, ...events]);
    },
    say: async (text) => {
      await host.insertText(text);
      setDone("It's in the text field. Change anything you like, then send it.");
      await host.collapse();
    },
  };

  function senderOf(m: BubbleMessage): ChatPerson {
    return vouched ?? knownPerson(m.from, snapshot) ?? person ?? { name: m.from.name };
  }

  if (asking) {
    return (
      <AskName
        onName={(name) => {
          const next: Sender = { uid: newUid(), name, app: true };
          remember({ ...memory, me: next });
          setAsking(null);
          asking(next);
        }}
      />
    );
  }
  if (done) {
    return (
      <Screen tone="go">
        <Hero net="Nice." sub={done}>
          <Art name="hands" className="hero-art small" />
        </Hero>
        <button
          className="btn block ink"
          onClick={() => {
            setDone(undefined);
            setLeft(true);
          }}
        >
          Something else
        </button>
      </Screen>
    );
  }
  const problem = error && <p className="error">{error}</p>;
  if (message) {
    const mine = message.from.uid === me?.uid;
    const friend = mine ? undefined : mixedUpWith(message, senderOf(message), snapshot, waiting);
    if (friend) {
      return (
        <Screen>
          <IsItThem
            friend={friend.name}
            from={message.from}
            about={
              message.kind === "deal"
                ? `Your offer was for ${friend.name}.`
                : `This tab is with ${friend.name}.`
            }
            isAnswer={message.kind === "deal"}
            onNo={() => setLeft(true)}
            onYes={() => setVouched(friend)}
          />
        </Screen>
      );
    }
    return (
      <Received
        message={message}
        mine={mine}
        from={senderOf(message)}
        chat={chat}
        problem={problem}
        onLeave={() => setLeft(true)}
      />
    );
  }
  return <Start chat={chat} problem={problem} />;
}

function Screen({ tone, children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <div className={`${toneClass(tone)} in-chat`}>
      <main className="app-main">{children}</main>
    </div>
  );
}

function AskName({ onName }: { onName: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <Screen>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onName(name.trim().slice(0, 60));
        }}
      >
        <div className="field">
          <label htmlFor="chat-name">What should friends call you?</label>
          <input
            id="chat-name"
            autoFocus
            autoComplete="given-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button className="btn primary block" disabled={!name.trim()}>
          Continue
        </button>
      </form>
    </Screen>
  );
}

// ---------- Starting something ----------

type Making =
  | { what: "offer"; iLend: boolean }
  | { what: "nudge"; cents: number; currency: string }
  | { what: "paid"; debts: ChatDebt[] };

function Start({ chat, problem }: { chat: Chat; problem: React.ReactNode }) {
  const [making, setMaking] = useState<Making>();
  const { snapshot, person } = chat;

  function begin(next: Making) {
    void host.expand();
    setMaking(next);
  }

  if (making && person) {
    const back = () => setMaking(undefined);
    if (making.what === "offer") {
      return <MakeOffer chat={chat} person={person} iLend={making.iLend} onBack={back} problem={problem} />;
    }
    if (making.what === "nudge") {
      return <Nudge chat={chat} person={person} {...making} onBack={back} />;
    }
    return <SayPaid chat={chat} person={person} debts={making.debts} onBack={back} problem={problem} />;
  }

  const sendable = snapshot.receipts.flatMap((receipt) => {
    const message = decodeMessage(receipt.code);
    return message?.kind === "split" ? [{ ...receipt, message }] : [];
  });
  const receipts = sendable.length > 0 && (
    <>
      <div className="section-title">Send a receipt to pick from</div>
      <div className="list" ref={smooth}>
        {sendable.map(({ message, title, totalCents, currency }) => (
          <button
            type="button"
            className="row"
            key={message.splitUid}
            onClick={() => chat.send(message, person ?? { name: "Friends" })}
          >
            <span className="avatar">
              <Icon name="receipt" size={22} />
            </span>
            <span className="grow title">{title}</span>
            <span className="amount">{formatMoney(totalCents, currency)}</span>
          </button>
        ))}
      </div>
    </>
  );

  if (chat.group) {
    return (
      <Screen tone="ground">
        {receipts || (
          <Hero
            net="Group chat"
            sub={`Start a receipt in ${APP_NAME} and send it here for everyone to pick from. Offers work one on one.`}
          />
        )}
        {problem}
      </Screen>
    );
  }
  if (!person) return <WhoIsThis chat={chat} />;

  const net = snapshot.people.find((p) => samePerson(p, person))?.nets[0] ?? {
    currency: snapshot.currency,
    netCents: 0,
  };
  // The app works out balances. Until it has seen what happened here, any
  // number would be out of date.
  const stale = chat.waiting.some((e) => samePerson(e.person, person));
  const amount = formatMoney(Math.abs(net.netCents), net.currency);
  const theirs = chat.debts.filter(
    (d) => !d.owedToMe && d.outstandingCents > 0 && samePerson(d.person, person),
  );
  return (
    <Screen tone={stale ? "ground" : balanceTone(net.netCents)}>
      <Hero
        net={stale ? person.name : net.netCents === 0 ? "All even" : amount}
        sub={
          <>
            {stale
              ? `Open ${APP_NAME} to update your tab.`
              : net.netCents === 0
                ? `with ${person.name}`
                : net.netCents > 0
                  ? `${person.name} owes you`
                  : `You owe ${person.name}`}{" "}
            <button type="button" className="text-btn" onClick={() => chat.setPerson(undefined)}>
              Not {person.name}?
            </button>
          </>
        }
      />
      <div className="btn-row">
        <button className="btn primary" onClick={() => begin({ what: "offer", iLend: false })}>
          Ask for some
        </button>
        <button className="btn ink" onClick={() => begin({ what: "offer", iLend: true })}>
          Spot them
        </button>
      </div>
      {net.netCents > 0 && !stale && (
        <button
          className="btn block"
          onClick={() => begin({ what: "nudge", cents: net.netCents, currency: net.currency })}
        >
          Nudge them
        </button>
      )}
      {theirs.length > 0 && (
        <button className="btn block" onClick={() => begin({ what: "paid", debts: theirs })}>
          I paid them back
        </button>
      )}
      {problem}
      {receipts}
    </Screen>
  );
}

function WhoIsThis({ chat }: { chat: Chat }) {
  const [name, setName] = useState("");
  const { people } = chat.snapshot;
  return (
    <Screen tone="ground">
      <Hero net="Who's this?" sub="Messages won't say, so pick once and it sticks." />
      {people.length > 0 && (
        <div className="chip-list">
          {people.map((p) => (
            <button
              type="button"
              className="chip"
              key={p.id}
              onClick={() => chat.setPerson({ id: p.id, name: p.name })}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
      <form
        className="field"
        style={{ flexDirection: "row" }}
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) chat.setPerson({ name: name.trim().slice(0, 60) });
        }}
      >
        <input
          aria-label="Someone new"
          style={{ flex: 1 }}
          value={name}
          onFocus={() => void host.expand()}
          onChange={(e) => setName(e.target.value)}
          placeholder={people.length > 0 ? "Or someone new" : "Their name"}
        />
        <button className="btn primary" disabled={!name.trim()}>
          Save
        </button>
      </form>
    </Screen>
  );
}

function Back({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="chat-head">
      <button type="button" className="btn icon" aria-label="Back" onClick={onBack}>
        <Icon name="back" />
      </button>
      <h1>{title}</h1>
    </div>
  );
}

function MakeOffer({
  chat,
  person,
  iLend,
  onBack,
  problem,
}: {
  chat: Chat;
  person: ChatPerson;
  iLend: boolean;
  onBack: () => void;
  problem: React.ReactNode;
}) {
  return (
    <Screen>
      <Back title={iLend ? `Spot ${person.name}` : `Ask ${person.name}`} onBack={onBack} />
      {problem}
      <DealTermsForm
        initial={{ amountCents: 0, currency: chat.snapshot.currency, interestType: "none" }}
        submitLabel="Put it in the chat"
        onSubmit={(terms, note) =>
          chat.asMe((me) =>
            chat.send(
              {
                kind: "deal",
                dealUid: newUid(),
                from: me,
                to: firstName(person.name).slice(0, 60),
                action: "offer",
                round: 1,
                senderLends: iLend,
                terms: tidy(terms),
                note: note.trim() || undefined,
                at: Date.now(),
              },
              person,
            ),
          )
        }
      />
    </Screen>
  );
}

/** Empty boxes mean "nothing", which a message leaves out. */
function tidy(terms: DealTerms): DealTerms {
  return {
    ...terms,
    description: terms.description?.trim() || undefined,
    perk: terms.perk?.trim() || undefined,
  };
}

function Nudge({
  chat,
  person,
  cents,
  currency,
  onBack,
}: {
  chat: Chat;
  person: ChatPerson;
  cents: number;
  currency: string;
  onBack: () => void;
}) {
  const [tone, setTone] = useState<NudgeTone>("silly");
  const [variant, setVariant] = useState(0);
  const text = buildNudge({
    name: person.name.split(/\s+/)[0],
    amount: formatMoney(cents, currency),
    tone,
    variant,
    payLines: payLines(chat.snapshot.handles, cents, currency, "our tab"),
  });
  return (
    <Screen>
      <Back title={`Nudge ${person.name}`} onBack={onBack} />
      <Segmented
        label="Tone"
        value={tone}
        options={NUDGE_TONES.map((t) => ({ value: t.tone, label: t.label }))}
        onChange={(next) => {
          setTone(next);
          setVariant(0);
        }}
      />
      <div className="message-preview">{text}</div>
      <div className="btn-row">
        <button className="btn" onClick={() => setVariant((v) => (v + 1) % nudgeCount(tone))}>
          Another one
        </button>
        <button className="btn primary" onClick={() => chat.say(text)}>
          Use it
        </button>
      </div>
    </Screen>
  );
}

function SayPaid({
  chat,
  person,
  debts,
  onBack,
  problem,
}: {
  chat: Chat;
  person: ChatPerson;
  debts: ChatDebt[];
  onBack: () => void;
  problem: React.ReactNode;
}) {
  const [debt, setDebt] = useState(debts[0]);
  const [amount, setAmount] = useState((debts[0].outstandingCents / 100).toFixed(2));
  const cents = parseMoneyToCents(amount) ?? 0;
  return (
    <Screen>
      <Back title={`Paid ${person.name}`} onBack={onBack} />
      {debts.length > 1 && (
        <div className="chip-list">
          {debts.map((d) => (
            <button
              type="button"
              key={d.uid}
              className={`chip ${d === debt ? "active" : ""}`}
              aria-pressed={d === debt}
              onClick={() => {
                setDebt(d);
                setAmount((d.outstandingCents / 100).toFixed(2));
              }}
            >
              {d.description || "Our tab"} {formatMoneyBrief(d.outstandingCents, d.currency)}
            </button>
          ))}
        </div>
      )}
      <div className="field">
        <label htmlFor="chat-paid">How much did you send? ({debt.currency})</label>
        <input
          id="chat-paid"
          className="num"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      <p className="hint">
        This doesn't move any money. It tells {person.name} to look for it, and it comes off the tab
        when they say they got it.
      </p>
      {problem}
      <button
        className="btn primary block"
        disabled={cents <= 0}
        onClick={() =>
          chat.asMe((me) =>
            chat.send(
              {
                kind: "payment",
                action: "sent",
                paymentUid: newUid(),
                debtUid: debt.uid,
                from: me,
                amountCents: cents,
                currency: debt.currency,
                date: Date.now(),
                description: debt.description?.slice(0, 120),
              },
              person,
            ),
          )
        }
      >
        Tell {person.name}
      </button>
    </Screen>
  );
}

// ---------- Opening a bubble ----------

interface ReceivedProps<M extends BubbleMessage = BubbleMessage> {
  message: M;
  from: ChatPerson;
  chat: Chat;
  problem: React.ReactNode;
}

function Received({
  message,
  mine,
  from,
  chat,
  problem,
  onLeave,
}: ReceivedProps & { mine: boolean; onLeave: () => void }) {
  if (mine) return <Mine message={message} chat={chat} onLeave={onLeave} />;
  switch (message.kind) {
    case "deal":
      return message.action === "offer" ? (
        <TheirOffer message={message} from={from} chat={chat} problem={problem} />
      ) : (
        <TheirAnswer message={message} chat={chat} />
      );
    case "payment":
      return <TheirPayment message={message} from={from} chat={chat} problem={problem} />;
    case "close":
      return (
        <Screen tone="go">
          <Hero
            over={message.from.name}
            net={message.status === "forgiven" ? "Forgave it" : "Called it even"}
            sub={message.description && `You're off the hook for ${message.description}.`}
          />
          <button
            className="btn primary big block"
            onClick={() => chat.take(message, `It clears when you open ${APP_NAME}.`)}
          >
            Clear it from my tab
          </button>
        </Screen>
      );
    case "split":
      return <TheirReceipt message={message} from={from} chat={chat} problem={problem} />;
    case "picks":
      return <TheirPicks message={message} chat={chat} />;
  }
}

/** I tapped my own bubble. */
function Mine({
  message,
  chat,
  onLeave,
}: {
  message: BubbleMessage;
  chat: Chat;
  onLeave: () => void;
}) {
  const { person, note } = chat;
  // Messages only says a bubble was sent while this is still open. Tapping it
  // later proves it was, so write it down in case that was missed.
  useEffect(() => {
    if (person) void note(message, person);
  }, []);
  const words = bubbleWords(message);
  return (
    <Screen tone="me">
      <Hero over={words.over} net={words.big} sub="You sent this one. Now you wait." />
      <button className="btn block" onClick={onLeave}>
        {chat.group ? "Send something else" : "Start something else"}
      </button>
    </Screen>
  );
}

function TheirOffer({ message, from, chat, problem }: ReceivedProps<DealMessage>) {
  const [countering, setCountering] = useState(false);
  const { terms } = message;
  const iLend = !message.senderLends;

  const answer = (patch: Partial<DealMessage>) =>
    chat.asMe((me) =>
      chat.send(
        {
          kind: "deal",
          dealUid: message.dealUid,
          from: me,
          senderLends: iLend,
          round: message.round,
          terms,
          action: "accept",
          at: Date.now(),
          ...patch,
        },
        from,
        message,
      ),
    );
  const counter = (next: DealTerms, note?: string) =>
    answer({
      action: "offer",
      round: message.round + 1,
      terms: tidy(next),
      note: note?.trim() || undefined,
    });

  if (countering) {
    return (
      <Screen>
        <Back title="Counteroffer" onBack={() => setCountering(false)} />
        {problem}
        <DealTermsForm initial={terms} submitLabel="Put it in the chat" onSubmit={counter} />
      </Screen>
    );
  }
  return (
    <Screen tone="them">
      <section className="hero">
        <div className="side-head">
          <h2>
            {message.from.name} {iLend ? "wants" : "offers"}
          </h2>
          {terms.description && <span>{terms.description}</span>}
        </div>
        <Offer round={{ terms, note: message.note }} />
        {chat.group && message.to && !sameFirstName(chat.snapshot.me?.name ?? "", message.to) && (
          <p className="hint">This one's for {message.to}. Not you? Leave it be.</p>
        )}
      </section>
      <button className="btn primary big block" onClick={() => answer({})}>
        Shake on it
      </button>
      <div className="chip-list">
        {counterIdeas(terms, iLend).map((idea) => (
          <button type="button" className="chip" key={idea.label} onClick={() => counter(idea.terms)}>
            {idea.label}
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button
          className="btn"
          onClick={() => {
            void host.expand();
            setCountering(true);
          }}
        >
          Counter
        </button>
        <button className="btn ink" onClick={() => answer({ action: "decline" })}>
          Walk away
        </button>
      </div>
      {problem}
    </Screen>
  );
}

function TheirAnswer({ message, chat }: { message: DealMessage; chat: Chat }) {
  const { name } = message.from;
  const agreed = message.action === "accept";
  const { terms } = message;
  const amount = formatMoneyBrief(terms.amountCents, terms.currency);
  return (
    <Screen tone={agreed ? "go" : undefined}>
      <Hero
        over={agreed ? `${name} shook on it` : `${name} walked away`}
        net={agreed ? "Deal!" : "No deal"}
        sub={
          agreed
            ? `${message.senderLends ? `${name} lends you` : `You lend ${name}`} ${amount}, ${describeExtras(terms).join(", ")}`
            : `on ${amount}`
        }
      />
      <button
        className={`btn block ${agreed ? "primary big" : ""}`}
        onClick={() =>
          chat.asMe((me) =>
            chat.take(
              message,
              agreed
                ? `It's on your tab the next time you open ${APP_NAME}.`
                : "Nothing went on either tab.",
              { ...message, from: me, action: "offer", senderLends: !message.senderLends },
            ),
          )
        }
      >
        {agreed ? "Put it on my tab" : "OK"}
      </button>
    </Screen>
  );
}

function TheirPayment({ message, from, chat, problem }: ReceivedProps<PaymentMessage>) {
  const debt = chat.debts.find((d) => d.uid === message.debtUid);
  const { name } = message.from;
  const amount = formatMoneyBrief(message.amountCents, message.currency);
  // Only whoever's owed can say it arrived.
  const theySent = message.action === "sent";
  if (!debt || debt.owedToMe !== theySent || debt.currency !== message.currency) {
    return (
      <Screen>
        <Hero
          net="Which tab?"
          sub={`This is about a tab that isn't on this phone. Open ${APP_NAME} once, then try again.`}
        />
      </Screen>
    );
  }
  const forWhat = message.description ? `for ${message.description}` : "";
  if (theySent) {
    const reply = (action: "received" | "unseen") =>
      chat.asMe((me) => chat.send({ ...message, from: me, action }, from, message));
    return (
      <Screen tone="me">
        <Hero over={`${name} says they sent you`} net={amount} sub={forWhat} />
        <div className="btn-row">
          <button className="btn primary" onClick={() => reply("received")}>
            Got it
          </button>
          <button className="btn" onClick={() => reply("unseen")}>
            Not yet
          </button>
        </div>
        {problem}
      </Screen>
    );
  }
  const received = message.action === "received";
  return (
    <Screen tone={received ? "go" : "them"}>
      <Hero
        over={received ? `${name} got your` : `${name} doesn't see your`}
        net={amount}
        sub={received ? forWhat : "Check that it went through."}
      />
      <button
        className="btn primary block"
        onClick={() =>
          chat.take(
            message,
            received
              ? `It comes off your tab when you open ${APP_NAME}.`
              : "It stays on your tab until they see it.",
          )
        }
      >
        {received ? "Take it off my tab" : "OK, I'll check"}
      </button>
    </Screen>
  );
}

function TheirReceipt({ message, from, chat, problem }: ReceivedProps<SplitMessage>) {
  useEffect(() => void host.expand(), []);
  return (
    <Screen tone="them">
      <PickItems
        message={message}
        myName={chat.snapshot.me?.name}
        onSend={(participantId, itemIds) =>
          chat.asMe((me) =>
            chat.send(
              { kind: "picks", splitUid: message.splitUid, from: me, participantId, itemIds },
              from,
              message,
            ),
          )
        }
      />
      {problem}
    </Screen>
  );
}

function TheirPicks({ message, chat }: { message: PicksMessage; chat: Chat }) {
  const receipt = chat.snapshot.receipts
    .map((r) => decodeMessage(r.code))
    .find((m): m is SplitMessage => m?.kind === "split" && m.splitUid === message.splitUid);
  if (!receipt) {
    return (
      <Screen>
        <Hero net="Which receipt?" sub="These picks go with one that's finished or on another phone." />
      </Screen>
    );
  }
  return (
    <Screen tone="them">
      <Hero over={`${message.from.name} had`} net={pickedNames(receipt, message.itemIds)} sub={receipt.title} />
      <button
        className="btn primary big block"
        onClick={() => chat.take(message, `It's on the receipt when you open ${APP_NAME}.`)}
      >
        Add to the receipt
      </button>
    </Screen>
  );
}
