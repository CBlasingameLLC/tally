import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Header } from "../components/Header";
import { Modal } from "../components/Modal";
import { addPerson } from "../features/people/api";
import { useSettings } from "../features/settings";
import {
  addTrip,
  useParticipantOptions,
  useTrips,
} from "../features/trips/api";
import { ME_ID } from "../db/models";
import { smooth } from "../lib/smooth";
import { Art } from "../components/Art";
import { GroupRow } from "../components/group/GroupRow";

export function TripsPage() {
  const trips = useTrips();
  const [search] = useSearchParams();
  const [adding, setAdding] = useState(search.has("new"));

  return (
    <div className="app">
      <Header title="Groups" back />
      <main className="app-main">
        {trips && trips.length > 0 ? (
          <div className="list" ref={smooth}>
            {trips.map((t) => (
              <GroupRow key={t.id} trip={t} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <Art name="hands" />
            <p>No groups yet.</p>
            <p className="muted">
              A trip, a house, a big weekend: anything where more than two
              people keep paying for things.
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
  const [search] = useSearchParams();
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
    // From Home, going back should skip the empty form.
    navigate(`/group/${id}`, { replace: search.has("new") });
  }

  return (
    <Modal title="New group" onClose={onClose}>
      <div className="field">
        <label htmlFor="trip-name">Name</label>
        <input
          id="trip-name"
          autoFocus
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Cabo"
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
        <label>Who's in it?</label>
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
          Leave yourself out if you're only keeping track for the others.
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
        Start it
      </button>
    </Modal>
  );
}
