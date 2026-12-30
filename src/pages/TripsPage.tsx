import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Header } from "../components/Header";
import { Modal } from "../components/Modal";
import { addPerson } from "../features/people/api";
import { useSettings } from "../features/settings";
import {
  addTrip,
  useParticipantOptions,
  useTripParticipantNets,
  useTrips,
} from "../features/trips/api";
import { formatMoney } from "../lib/format";
import { ME_ID } from "../db/models";
import type { Trip } from "../db/models";
import { smooth } from "../lib/smooth";
import { Art } from "../components/Art";

function TripRow({ trip }: { trip: Trip }) {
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
        <span className="meta">
          {trip.participantIds.length}{" "}
          {trip.participantIds.length === 1 ? "person" : "people"}
          {trip.status === "settled" ? " · settled" : ""}
        </span>
      </span>
      {isParticipant ? (
        <span
          className={`amount ${
            !myNet ? "" : myNet > 0 ? "pos" : "neg"
          }`}
        >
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

export function TripsPage() {
  const trips = useTrips();
  const [adding, setAdding] = useState(false);

  return (
    <div className="app">
      <Header title="Groups" back />
      <main className="app-main">
        {trips && trips.length > 0 ? (
          <div className="list" ref={smooth}>
            {trips.map((t) => (
              <TripRow key={t.id} trip={t} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <Art name="hands" />
            <p>No groups yet.</p>
            <p className="muted">
              Start one to split costs across a group — "Mexico Trip," a
              roommate house fund, anything with more than one person.
            </p>
          </div>
        )}
      </main>

      <button
        className="fab"
        aria-label="New group"
        onClick={() => setAdding(true)}
      >
        <Icon name="plus" size={26} />
      </button>

      {adding && <AddTripModal onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddTripModal({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const settings = useSettings();
  const options = useParticipantOptions();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [selected, setSelected] = useState<number[]>([ME_ID]);
  const [newPersonName, setNewPersonName] = useState("");
  const [error, setError] = useState("");

  function toggle(id: number) {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function addNewPerson() {
    const trimmed = newPersonName.trim();
    if (!trimmed) return;
    const id = await addPerson(trimmed);
    setSelected((prev) => [...prev, id]);
    setNewPersonName("");
  }

  async function save() {
    if (!name.trim()) {
      setError("Give the group a name.");
      return;
    }
    if (selected.length < 2) {
      setError("Add at least two people to split costs across.");
      return;
    }
    const id = await addTrip({
      name,
      note,
      currency: settings?.defaultCurrency ?? "USD",
      participantIds: selected,
    });
    onClose();
    navigate(`/group/${id}`);
  }

  return (
    <Modal title="New group" onClose={onClose}>
      <div className="field">
        <label htmlFor="trip-name">Name</label>
        <input
          id="trip-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Mexico Trip"
        />
      </div>
      <div className="field">
        <label htmlFor="trip-note">Note (optional)</label>
        <input
          id="trip-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <div className="field">
        <label>Who's on this trip?</label>
        <div className="chip-list">
          {options?.map((o) => (
            <button
              type="button"
              key={o.id}
              className={`chip ${selected.includes(o.id) ? "active" : ""}`}
              onClick={() => toggle(o.id)}
            >
              {o.name}
            </button>
          ))}
        </div>
        <p className="muted" style={{ fontSize: "0.8rem", marginTop: 8 }}>
          You don't have to include yourself — a trip can be a ledger for a
          group you're tracking on behalf of, not financially part of.
        </p>
      </div>
      <div className="field">
        <label htmlFor="new-person">Add someone new</label>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            id="new-person"
            value={newPersonName}
            onChange={(e) => setNewPersonName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addNewPerson()}
            placeholder="Name"
          />
          <button type="button" className="btn" onClick={addNewPerson}>
            + Add
          </button>
        </div>
      </div>
      {error && <p style={{ color: "var(--negative)" }}>{error}</p>}
      <button className="btn primary block" onClick={save}>
        Create trip
      </button>
    </Modal>
  );
}
