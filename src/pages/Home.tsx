import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Header } from "../components/Header";
import { Hero, toneClass } from "../components/Hero";
import { Icon, type IconName } from "../components/Icon";
import { Modal } from "../components/Modal";
import { TugBar } from "../components/TugBar";
import { usePersonNetCents, useOverallSummary } from "../features/balances";
import { useOpenDeals } from "../features/deals/api";
import { useDebtsForPerson } from "../features/debts/api";
import { useFavorsForPerson } from "../features/favors/api";
import { addPerson, usePeople } from "../features/people/api";
import {
  completeReminder,
  useUpcomingReminders,
} from "../features/reminders/api";
import { useSettings } from "../features/settings";
import { createSplit, useDraftSplits } from "../features/splits/api";
import { useTripParticipantNets, useTrips } from "../features/trips/api";
import { estimateInBase } from "../lib/currency";
import { APP_NAME } from "../lib/brand";
import { currentTerms } from "../lib/deal";
import { formatMoney, formatMoneyBrief } from "../lib/format";
import { findEncoded } from "../lib/messages";
import { describeDue } from "../lib/reminders";
import { ME_ID, type Debt, type Favor, type Person, type Trip } from "../db/models";
import { smooth } from "../lib/smooth";
import { Art } from "../components/Art";
import { SwipeRow } from "../components/SwipeRow";
import { NudgeSheet } from "../components/NudgeSheet";

/** What a person's tab is about, in a few words. */
function tabDetail(debts: Debt[], favors: Favor[], even: boolean): string {
  const about = debts
    .filter((d) => d.status === "open" && d.description)
    .map((d) => d.description!);
  const owed = favors.filter((f) => f.doneAt === undefined).map((f) => f.what);
  const parts = [...new Set([...about, ...owed])];
  return parts.join(", ") || (even ? "Nothing between you" : "Your tab");
}

function PersonRow({ person }: { person: Person }) {
  const nets = usePersonNetCents(person.id);
  const debts = useDebtsForPerson(person.id);
  const favors = useFavorsForPerson(person.id);
  const [nudging, setNudging] = useState(false);
  const navigate = useNavigate();
  if (!nets || !debts || !favors) return <div className="tug even" />;
  const { netCents, currency } = nets[0];
  const more = nets.length - 1;
  const owed = favors.filter((f) => f.doneAt === undefined).length;
  const bar = (
    <TugBar
      to={`/person/${person.id}`}
      name={person.name}
      detail={tabDetail(debts, favors, netCents === 0)}
      netCents={netCents}
      even={netCents === 0}
      tag={
        netCents !== 0
          ? formatMoney(Math.abs(netCents), currency)
          : owed > 0
            ? `${owed} favor${owed === 1 ? "" : "s"}`
            : "Even"
      }
      tagNote={
        (netCents === 0 ? (owed > 0 ? "to go" : "all square") : netCents > 0 ? "owes you" : "you owe") +
        (more > 0 ? ` +${more} more` : "")
      }
    />
  );
  return (
    <>
      <SwipeRow
        actions={[
          {
            label: "Offer",
            icon: "handshake",
            tone: "go",
            onAction: () => navigate(`/deal/new?person=${person.id}`),
          },
          ...(netCents > 0
            ? [
                {
                  label: "Nudge",
                  icon: "wave" as const,
                  tone: "me" as const,
                  onAction: () => setNudging(true),
                },
              ]
            : []),
        ]}
      >
        {bar}
      </SwipeRow>
      {nudging && (
        <NudgeSheet
          name={person.name}
          amountCents={netCents}
          currency={currency}
          onClose={() => setNudging(false)}
        />
      )}
    </>
  );
}

export function Home() {
  const people = usePeople();
  const summaries = useOverallSummary();
  const settings = useSettings();
  const currency = settings?.defaultCurrency ?? "USD";
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<"menu" | "person" | "link" | null>(null);

  // Nothing half-loaded: it would say "All even" before it knew.
  if (!people || !summaries || !settings) return <div className="opening" />;

  const primary = summaries[0];
  const net = primary.netCents;
  const extraSummaries = summaries.slice(1);
  const estimatedTotal = extraSummaries.reduce<number | null>((sum, s) => {
    if (sum === null) return null;
    const est = estimateInBase(s.netCents, s.currency, currency, settings.fxCache);
    return est === null ? null : sum + est;
  }, net);
  const bothWays = primary.owedToMeCents > 0 && primary.iOweCents > 0;

  return (
    <div className={toneClass("ground")}>
      <Header
        title={APP_NAME}
        right={
          <Link className="btn icon" to="/settings" aria-label="Settings">
            <Icon name="settings" />
          </Link>
        }
      />
      <main className="app-main with-dock">
        <Hero
          net={net === 0 ? "All even" : formatMoney(Math.abs(net), currency)}
          sub={
            net === 0
              ? "Nobody owes anybody. Beautiful."
              : net > 0
                ? "in your favor, all in all"
                : "is what you owe, all in all"
          }
        >
          <div className="hero-pills">
            {bothWays && (
              <>
                <span>{formatMoney(primary.owedToMeCents, currency)} coming</span>
                <span>{formatMoney(primary.iOweCents, currency)} going</span>
              </>
            )}
            {extraSummaries.map((s) => (
              <span key={s.currency}>
                {formatMoney(Math.abs(s.netCents), s.currency)} {s.netCents > 0 ? "coming" : "going"}
              </span>
            ))}
            {people.length > 0 && (
              <Link className="hero-pills-link" to="/stats">
                All-time stats
              </Link>
            )}
          </div>
          {estimatedTotal !== null && extraSummaries.length > 0 && (
            <p className="hint" style={{ marginTop: 10 }}>
              About {formatMoney(Math.abs(estimatedTotal), currency)} in all, using your saved
              exchange rate
            </p>
          )}
          <Art name="shake" className="hero-art" />
        </Hero>

        {people.length > 0 ? (
          <div className="list" ref={smooth}>
            <OpenDeals people={people} />
            {people.map((p) => (
              <PersonRow key={p.id} person={p} />
            ))}
          </div>
        ) : (
          <p className="hint" style={{ textAlign: "center", fontSize: "1rem" }}>
            Split a bill or make somebody an offer. Their tab shows up here.
          </p>
        )}

        <DraftReceipts />

        <RemindersSection />

        <TripsSection />
      </main>

      <div className="dock">
        <button className="btn icon" aria-label="Add something" onClick={() => setSheet("menu")}>
          <Icon name="plus" size={24} />
        </button>
        <button
          className="btn ink"
          onClick={async () => navigate(`/split/${await createSplit(currency)}`)}
        >
          Split a bill
        </button>
        <Link className="btn primary link-btn" to="/deal/new">
          New offer
        </Link>
      </div>

      {sheet === "menu" && (
        <AddMenu
          onPerson={() => setSheet("person")}
          onLink={() => setSheet("link")}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "person" && <AddPersonModal onClose={() => setSheet(null)} />}
      {sheet === "link" && <OpenLinkModal onClose={() => setSheet(null)} />}
    </div>
  );
}

function AddMenu({
  onPerson,
  onLink,
  onClose,
}: {
  onPerson: () => void;
  onLink: () => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const item = (icon: IconName, title: string, meta: string, onClick: () => void) => (
    <button type="button" className="row" onClick={onClick}>
      <span className="avatar">
        <Icon name={icon} size={22} />
      </span>
      <span className="grow">
        <span className="title">{title}</span>
        <br />
        <span className="meta">{meta}</span>
      </span>
    </button>
  );
  return (
    <Modal title="What's up?" onClose={onClose}>
      <div className="list" ref={smooth}>
        {item("addPerson", "Add a friend", "Then write down a debt, a favor, or the rent", onPerson)}
        {item("link", "Open a link", "Paste something a friend sent you", onLink)}
        {item("group", "Start a group", "A trip or a house with lots of expenses", () =>
          navigate("/groups"),
        )}
      </div>
    </Modal>
  );
}

function OpenLinkModal({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  function open(e: React.FormEvent) {
    e.preventDefault();
    const code = findEncoded(text);
    if (!code) {
      setError("There's no link in that. Copy the whole message and try again.");
      return;
    }
    navigate(`/open/${code}`);
  }

  return (
    <Modal title="Open a link" onClose={onClose}>
      <form onSubmit={open}>
        <div className="field">
          <label htmlFor="pasted">Paste the message or link</label>
          <textarea
            id="pasted"
            rows={4}
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        {error && <p className="error" style={{ marginBottom: 12 }}>{error}</p>}
        <button className="btn primary block">Open</button>
      </form>
    </Modal>
  );
}

/** Offers on the table, above everything else so nobody's left hanging. */
function OpenDeals({ people }: { people: Person[] }) {
  const deals = useOpenDeals();
  return (
    <>
      {deals?.map((deal) => {
        const terms = currentTerms(deal);
        const name = people.find((p) => p.id === deal.personId)?.name ?? "Someone";
        const amount = formatMoneyBrief(terms.amountCents, terms.currency);
        return (
          <TugBar
            key={deal.id}
            to={`/deal/${deal.id}`}
            name={name}
            detail={
              (deal.status === "myMove"
                ? deal.iLend
                  ? `Wants ${amount}`
                  : `Offers ${amount}`
                : deal.iLend
                  ? `You offered ${amount}`
                  : `You asked for ${amount}`) +
              (terms.description ? ` for ${terms.description}` : "")
            }
            netCents={0}
            tag={deal.status === "myMove" ? "Your move" : "Waiting"}
            tagNote="open offer"
          />
        );
      })}
    </>
  );
}

function DraftReceipts() {
  const drafts = useDraftSplits();
  if (!drafts || drafts.length === 0) return null;
  return (
    <>
      <div className="section-title">Unfinished receipts</div>
      <div className="list" ref={smooth}>
        {drafts.map((split) => (
          <Link className="row" key={split.id} to={`/split/${split.id}`}>
            <span className="avatar">
              <Icon name="receipt" size={22} />
            </span>
            <span className="grow">
              <span className="title">{split.title || "Untitled receipt"}</span>
              <br />
              <span className="meta">
                {split.pickedIds.length > 0
                  ? `${split.pickedIds.length} picked so far`
                  : "Not on the tab yet"}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}

function RemindersSection() {
  const reminders = useUpcomingReminders();
  if (!reminders || reminders.length === 0) return null;

  // Show anything overdue or due today, plus the next few upcoming.
  const due = reminders.filter((r) => r.status !== "upcoming");
  const upcoming = reminders.filter((r) => r.status === "upcoming").slice(0, 3);
  const shown = [...due, ...upcoming];
  if (shown.length === 0) return null;

  return (
    <>
      <div className="section-title">Reminders</div>
      <div className="list" ref={smooth}>
        {shown.map(({ reminder, debt, personName, status }) => (
          <SwipeRow
            key={reminder.id}
            actions={[
              {
                label: "Done",
                icon: "check",
                tone: "go",
                onAction: () => completeReminder(reminder.id!),
              },
            ]}
          >
            <div className="row">
              <Link
                className="grow"
                to={`/debt/${debt.id}`}
                style={{ minWidth: 0 }}
              >
                <span
                  className="title"
                  style={
                    status === "overdue"
                      ? { color: "var(--negative)" }
                      : undefined
                  }
                >
                  {describeDue(reminder.dueDate)}
                </span>
                <br />
                <span className="meta">
                  {personName}
                  {debt.description ? ` · ${debt.description}` : ""}
                </span>
              </Link>
              <button
                className="btn icon"
                aria-label="Mark reminder done"
                onClick={() => reminder.id && completeReminder(reminder.id)}
              >
                <Icon name="check" />
              </button>
            </div>
          </SwipeRow>
        ))}
      </div>
    </>
  );
}

function TripsSection() {
  const active = useTrips()?.filter((t) => t.status === "active") ?? [];
  if (active.length === 0) return null;
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div className="section-title">Groups</div>
        <Link className="btn ghost" to="/groups">
          See all
        </Link>
      </div>
      <div className="list" ref={smooth}>
        {active.slice(0, 3).map((t) => (
          <TripHomeRow key={t.id} trip={t} />
        ))}
      </div>
    </>
  );
}

function TripHomeRow({ trip }: { trip: Trip }) {
  const nets = useTripParticipantNets(trip.id);
  const isParticipant = trip.participantIds.includes(ME_ID);
  const myNet = nets?.find((n) => n.participantId === ME_ID)?.netCents;

  return (
    <Link className="row" to={`/group/${trip.id}`}>
      <span className="avatar">
            <Icon name="group" size={22} />
          </span>
      <span className="grow">
        <span className="title">{trip.name}</span>
        <br />
        <span className="meta">{trip.participantIds.length} people</span>
      </span>
      {isParticipant ? (
        <span className={`amount ${!myNet ? "" : myNet > 0 ? "pos" : "neg"}`}>
          {myNet === undefined
            ? "…"
            : myNet === 0
              ? "—"
              : formatMoney(Math.abs(myNet), trip.currency)}
        </span>
      ) : (
        <span className="pill">Not you</span>
      )}
    </Link>
  );
}

function AddPersonModal({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");

  async function save() {
    if (!name.trim()) return;
    const id = await addPerson(name, note);
    onClose();
    navigate(`/person/${id}`);
  }

  return (
    <Modal title="Add a friend" onClose={onClose}>
      <div className="field">
        <label htmlFor="name">Name</label>
        <input
          id="name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
          placeholder="e.g. Alex Rivera"
        />
      </div>
      <div className="field">
        <label htmlFor="note">Note (optional)</label>
        <input
          id="note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="How you know them, etc."
        />
      </div>
      <button className="btn primary block" onClick={save}>
        Add friend
      </button>
    </Modal>
  );
}
