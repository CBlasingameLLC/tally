import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Header } from "../components/Header";
import { Modal } from "../components/Modal";
import { addPerson, usePeople } from "../features/people/api";
import { usePersonNetCents, useOverallSummary } from "../features/balances";
import {
  completeReminder,
  useUpcomingReminders,
} from "../features/reminders/api";
import { useTripParticipantNets, useTrips } from "../features/trips/api";
import { useOpenDeals } from "../features/deals/api";
import { createSplit, useDraftSplits } from "../features/splits/api";
import { useSettings } from "../features/settings";
import { estimateInBase } from "../lib/currency";
import { APP_NAME } from "../lib/brand";
import { currentTerms } from "../lib/deal";
import { formatMoney } from "../lib/format";
import { findEncoded } from "../lib/messages";
import { describeDue } from "../lib/reminders";
import { ME_ID, type Person, type Trip } from "../db/models";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function PersonRow({ person }: { person: Person }) {
  const nets = usePersonNetCents(person.id);
  const primary = nets?.[0];
  const cents = primary?.netCents ?? 0;
  const settled = cents === 0;
  const extra = (nets?.length ?? 0) - 1;
  return (
    <Link className="row" to={`/person/${person.id}`}>
      <span className="avatar">{initials(person.name)}</span>
      <span className="grow">
        <span className="title">{person.name}</span>
        <br />
        <span className="meta">
          {settled ? "Settled up" : cents > 0 ? "owes you" : "you owe"}
          {extra > 0 ? ` · +${extra} more currenc${extra === 1 ? "y" : "ies"}` : ""}
        </span>
      </span>
      <span className={`amount ${settled ? "" : cents > 0 ? "pos" : "neg"}`}>
        {settled ? "—" : formatMoney(Math.abs(cents), primary?.currency ?? "USD")}
      </span>
    </Link>
  );
}

export function Home() {
  const people = usePeople();
  const summaries = useOverallSummary();
  const settings = useSettings();
  const currency = settings?.defaultCurrency ?? "USD";
  const [sheet, setSheet] = useState<"menu" | "person" | "link" | null>(null);

  const primary = summaries?.[0];
  const net = primary?.netCents ?? 0;
  const extraSummaries = summaries?.slice(1) ?? [];
  const estimatedTotal = extraSummaries.reduce<number | null>((sum, s) => {
    if (sum === null) return null;
    const est = estimateInBase(s.netCents, s.currency, currency, settings?.fxCache);
    return est === null ? null : sum + est;
  }, net);

  return (
    <div className="app">
      <Header
        title={APP_NAME}
        right={
          <Link className="btn ghost" to="/settings" aria-label="Settings">
            ⚙
          </Link>
        }
      />
      <main className="app-main">
        <section className="card summary-card">
          <div className={`net ${net === 0 ? "" : net > 0 ? "pos" : "neg"}`}>
            {formatMoney(Math.abs(net), currency)}
          </div>
          <div className="sub">
            {net === 0
              ? "You're all settled up"
              : net > 0
                ? "owed to you, on balance"
                : "you owe, on balance"}
          </div>
          <div className="summary-split">
            <div>
              <div className="label">Owed to you</div>
              <div className="value pos">
                {formatMoney(primary?.owedToMeCents ?? 0, currency)}
              </div>
            </div>
            <div>
              <div className="label">You owe</div>
              <div className="value neg">
                {formatMoney(primary?.iOweCents ?? 0, currency)}
              </div>
            </div>
          </div>
          {extraSummaries.length > 0 && (
            <div className="summary-split">
              {extraSummaries.map((s) => (
                <div key={s.currency}>
                  <div className="label">{s.currency}</div>
                  <div className={`value ${s.netCents === 0 ? "" : s.netCents > 0 ? "pos" : "neg"}`}>
                    {formatMoney(Math.abs(s.netCents), s.currency)}
                  </div>
                </div>
              ))}
            </div>
          )}
          {estimatedTotal !== null && extraSummaries.length > 0 && (
            <p className="muted" style={{ fontSize: "0.8rem", marginTop: 8 }}>
              ≈ {formatMoney(Math.abs(estimatedTotal), currency)} total, converting foreign
              balances with your Currency Calculator rate
            </p>
          )}
          <Link className="btn ghost" to="/stats" style={{ marginTop: 10 }}>
            View lifetime stats →
          </Link>
        </section>

        <InProgressSection />

        <RemindersSection />

        <TripsSection />

        <div className="section-title">People</div>
        {people && people.length > 0 ? (
          <div className="list">
            {people.map((p) => (
              <PersonRow key={p.id} person={p} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <div className="big">🤝</div>
            <p>No one here yet.</p>
            <p className="muted">
              Split a receipt, make a deal, or add a friend with +.
            </p>
          </div>
        )}
      </main>

      <button
        className="fab"
        aria-label="Add something"
        onClick={() => setSheet("menu")}
      >
        +
      </button>

      {sheet === "menu" && (
        <AddMenu
          currency={currency}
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
  currency,
  onPerson,
  onLink,
  onClose,
}: {
  currency: string;
  onPerson: () => void;
  onLink: () => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const item = (emoji: string, title: string, meta: string, onClick: () => void) => (
    <button type="button" className="row" onClick={onClick}>
      <span aria-hidden="true" style={{ fontSize: "1.4rem" }}>
        {emoji}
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
      <div className="list">
        {item("🧾", "Split a receipt", "Everyone pays for what they had", async () =>
          navigate(`/split/${await createSplit(currency)}`),
        )}
        {item("🤝", "Make a deal", "Borrow or lend, and haggle over it", () =>
          navigate("/deal/new"),
        )}
        {item("👋", "Add a person", "Start a tab with someone", onPerson)}
        {item("🔗", "Open a link", "Paste something a friend sent you", onLink)}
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

/** Negotiations and half-finished receipts, so neither gets forgotten. */
function InProgressSection() {
  const deals = useOpenDeals();
  const drafts = useDraftSplits();
  const people = usePeople();
  if (!deals || !drafts || !people || deals.length + drafts.length === 0) return null;
  const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? "Someone";

  return (
    <>
      <div className="section-title">In progress</div>
      <div className="list">
        {deals.map((deal) => {
          const terms = currentTerms(deal);
          return (
            <Link className="row" key={`d${deal.id}`} to={`/deal/${deal.id}`}>
              <span className="avatar">🤝</span>
              <span className="grow">
                <span className="title">{nameOf(deal.personId)}</span>
                <br />
                <span className="meta">
                  {deal.status === "myMove" ? "Your move" : "Waiting on them"}
                  {terms.description ? ` · ${terms.description}` : ""}
                </span>
              </span>
              <span className="amount">{formatMoney(terms.amountCents, terms.currency)}</span>
            </Link>
          );
        })}
        {drafts.map((split) => (
          <Link className="row" key={`s${split.id}`} to={`/split/${split.id}`}>
            <span className="avatar">🧾</span>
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
      <div className="list">
        {shown.map(({ reminder, debt, personName, status }) => (
          <div className="row" key={reminder.id}>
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
              className="btn ghost"
              aria-label="Mark reminder done"
              onClick={() => reminder.id && completeReminder(reminder.id)}
            >
              ✓
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

function TripsSection() {
  const trips = useTrips();
  if (trips === undefined) return null;
  const active = trips.filter((t) => t.status === "active").slice(0, 3);

  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div className="section-title" style={{ margin: 0 }}>
          Groups
        </div>
        <Link className="btn ghost" to="/groups">
          {trips.length > 0 ? "View all" : "+ New"}
        </Link>
      </div>
      {active.length > 0 ? (
        <div className="list">
          {active.map((t) => (
            <TripHomeRow key={t.id} trip={t} />
          ))}
        </div>
      ) : (
        <Link className="row" to="/groups">
          <span className="avatar">🧳</span>
          <span className="grow">
            <span className="title">Split costs with a group</span>
            <br />
            <span className="meta">
              e.g. "Mexico Trip" — track who owes whom
            </span>
          </span>
        </Link>
      )}
    </>
  );
}

function TripHomeRow({ trip }: { trip: Trip }) {
  const nets = useTripParticipantNets(trip.id);
  const isParticipant = trip.participantIds.includes(ME_ID);
  const myNet = nets?.find((n) => n.participantId === ME_ID)?.netCents;

  return (
    <Link className="row" to={`/group/${trip.id}`}>
      <span className="avatar">🧳</span>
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
    <Modal title="Add a person" onClose={onClose}>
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
        Add person
      </button>
    </Modal>
  );
}
