import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Trip } from "../../db/models";
import { addPerson } from "../../features/people/api";
import {
  addTripParticipant,
  deleteTrip,
  isMine,
  participantLabel,
  removeTripParticipant,
  setTripStatus,
  updateTrip,
  type ParticipantOption,
} from "../../features/trips/api";
import { leaveTrip } from "../../features/trips/shared";
import { feel } from "../../lib/feel";
import { isShared } from "../../lib/room";
import { Modal } from "../Modal";
import { LeaveButton } from "./ShareGroup";

/** The group itself: its name, who's in it, and being done with it. In somebody
 *  else's group, those first two are theirs. */
export function GroupSheet({
  trip,
  netCents,
  options,
  onRecord,
  onClose,
}: {
  trip: Trip;
  netCents: number;
  options: ParticipantOption[] | undefined;
  onRecord: () => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [name, setName] = useState(trip.name);
  const [note, setNote] = useState(trip.note ?? "");
  const [newPersonName, setNewPersonName] = useState("");
  const [error, setError] = useState("");
  const mine = isMine(trip);
  const shared = isShared(trip);

  const why = (err: unknown) => (err instanceof Error ? err.message : "");

  async function toggleParticipant(id: number) {
    setError("");
    const isIn = trip.participantIds.includes(id);
    try {
      await (isIn ? removeTripParticipant(trip.id!, id) : addTripParticipant(trip.id!, id));
    } catch (err) {
      setError(
        isIn ? `${participantLabel(id, options)} can't be removed yet. ${why(err)}` : why(err),
      );
    }
  }

  async function addNewPerson() {
    const trimmed = newPersonName.trim();
    if (!trimmed) return;
    setNewPersonName("");
    await toggleParticipant(await addPerson(trimmed));
  }

  async function save() {
    if (!name.trim()) {
      setError("Give the group a name.");
      return;
    }
    await updateTrip(trip.id!, {
      ...(mine && { name: name.trim() }),
      note: note.trim() || undefined,
    });
    onClose();
  }

  async function remove() {
    const others = !shared
      ? "This can't be undone."
      : mine
        ? "It stops being shared, and the others keep their copies. This can't be undone."
        : "You leave it, and the others keep it. This can't be undone.";
    if (!confirm(`Delete "${trip.name}" and everything in it from your phone? ${others}`)) return;
    try {
      if (shared) await leaveTrip(trip);
      await deleteTrip(trip.id!);
      feel("trash");
      onClose();
      navigate("/groups", { replace: true });
    } catch (err) {
      setError(why(err) || "iCloud didn't answer. Try again.");
    }
  }

  return (
    <Modal title={mine ? "Edit group" : trip.name} onClose={onClose}>
      {mine && (
        <div className="field">
          <label htmlFor="edit-trip-name">Name</label>
          <input
            id="edit-trip-name"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      )}
      <div className="field">
        <label htmlFor="edit-trip-note">
          Note {shared ? "(only you see it)" : "(optional)"}
        </label>
        <input id="edit-trip-note" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {mine && (
        <>
          <div className="field">
            <label>Who's in it</label>
            <div className="chip-list">
              {options?.map((o) => (
                <button
                  type="button"
                  key={o.id}
                  className={`chip ${trip.participantIds.includes(o.id) ? "active" : ""}`}
                  aria-pressed={trip.participantIds.includes(o.id)}
                  // It's kept in my iCloud, so I can't be out of it.
                  disabled={shared && o.id === 0}
                  onClick={() => toggleParticipant(o.id)}
                >
                  {o.name}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="edit-new-person">Add someone new</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                id="edit-new-person"
                value={newPersonName}
                onChange={(e) => setNewPersonName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addNewPerson()}
                placeholder="Name"
              />
              <button type="button" className="btn" onClick={addNewPerson}>
                Add
              </button>
            </div>
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </p>
      )}
      <div className="stack">
        <button className="btn primary block" onClick={save}>
          Save changes
        </button>
        <button className="btn block" onClick={onRecord}>
          Write down a payment
        </button>
        <button
          className="btn block"
          onClick={async () => {
            await setTripStatus(trip.id!, trip.status === "active" ? "settled" : "active");
            onClose();
          }}
        >
          {trip.status === "active" ? "Put it away" : "Bring it back"}
        </button>
        <LeaveButton trip={trip} netCents={netCents} />
        <button className="btn danger block" data-feel="none" onClick={remove}>
          Delete group
        </button>
      </div>
    </Modal>
  );
}
