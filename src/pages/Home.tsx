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
import { useSettings } from "../features/settings";
import { useOverallStats } from "../features/stats";
import { StatGrid } from "../components/StatGrid";
import { formatMoney } from "../lib/format";
import { describeDue } from "../lib/reminders";
import { ME_ID, type Person, type Trip } from "../db/models";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function PersonRow({ person, currency }: { person: Person; currency: string }) {
  const net = usePersonNetCents(person.id);
  const cents = net ?? 0;
  const settled = cents === 0;
  return (
    <Link className="row" to={`/person/${person.id}`}>
      <span className="avatar">{initials(person.name)}</span>
      <span className="grow">
        <span className="title">{person.name}</span>
        <br />
        <span className="meta">
          {settled
            ? "Settled up"
            : cents > 0
              ? "owes you"
              : "you owe"}
        </span>
      </span>
      <span className={`amount ${settled ? "" : cents > 0 ? "pos" : "neg"}`}>
        {settled ? "—" : formatMoney(Math.abs(cents), currency)}
      </span>
    </Link>
  );
}

export function Home() {
  const people = usePeople();
  const summary = useOverallSummary();
  const stats = useOverallStats();
  const settings = useSettings();
  const currency = settings?.defaultCurrency ?? "USD";
  const [adding, setAdding] = useState(false);

  const net = summary?.netCents ?? 0;

  return (
    <div className="app">
      <Header
        title="Tally"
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
                {formatMoney(summary?.owedToMeCents ?? 0, currency)}
              </div>
            </div>
            <div>
              <div className="label">You owe</div>
              <div className="value neg">
                {formatMoney(summary?.iOweCents ?? 0, currency)}
              </div>
            </div>
          </div>
        </section>

        <RemindersSection />

        <TripsSection currency={currency} />

        {stats && (stats.totals.lentCents > 0 || stats.totals.borrowedCents > 0) && (
          <section className="card">
            <div className="section-title">Lifetime stats</div>
            <StatGrid totals={stats.totals} currency={currency} />
          </section>
        )}

        <div className="section-title">People</div>
        {people && people.length > 0 ? (
          <div className="list">
            {people.map((p) => (
              <PersonRow key={p.id} person={p} currency={currency} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <div className="big">🤝</div>
            <p>No one here yet.</p>
            <p className="muted">
              Add a friend to start tracking what's owed.
            </p>
          </div>
        )}
      </main>

      <button
        className="fab"
        aria-label="Add person"
        onClick={() => setAdding(true)}
      >
        +
      </button>

      {adding && <AddPersonModal onClose={() => setAdding(false)} />}
    </div>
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

function TripsSection({ currency }: { currency: string }) {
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
          Trips
        </div>
        <Link className="btn ghost" to="/trips">
          {trips.length > 0 ? "View all" : "+ New"}
        </Link>
      </div>
      {active.length > 0 ? (
        <div className="list">
          {active.map((t) => (
            <TripHomeRow key={t.id} trip={t} currency={currency} />
          ))}
        </div>
      ) : (
        <Link className="row" to="/trips">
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

function TripHomeRow({ trip, currency }: { trip: Trip; currency: string }) {
  const nets = useTripParticipantNets(trip.id);
  const isParticipant = trip.participantIds.includes(ME_ID);
  const myNet = nets?.find((n) => n.participantId === ME_ID)?.netCents;

  return (
    <Link className="row" to={`/trip/${trip.id}`}>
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
              : formatMoney(Math.abs(myNet), currency)}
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
