import { useState } from "react";
import type { DebtDirection, Favor } from "../db/models";
import { addFavor, deleteFavor, setFavorDone, useFavorsForPerson } from "../features/favors/api";
import { usePerson } from "../features/people/api";
import { formatDate } from "../lib/format";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { NudgeSheet } from "./NudgeSheet";
import { smooth } from "../lib/smooth";
import { Segmented } from "./Segmented";
import { deleteAction, SwipeRow } from "./SwipeRow";

/** What two people owe each other that isn't money. */
export function FavorsCard({ personId, name }: { personId: number; name: string }) {
  const favors = useFavorsForPerson(personId);
  const person = usePerson(personId);
  const [nudging, setNudging] = useState<Favor | null>(null);
  if (!favors || favors.length === 0) return null;

  return (
    <>
      <div className="section-title">Favors</div>
      <div className="list" ref={smooth}>
        {favors.map((favor) => {
          const done = favor.doneAt !== undefined;
          const theyOweMe = favor.direction === "owedToMe";
          return (
            <SwipeRow
              key={favor.id}
              actions={[
                {
                  label: done ? "Not yet" : "Done",
                  icon: done ? "repeat" : "check",
                  tone: "go",
                  onAction: () => setFavorDone(favor.id!, !done),
                },
                deleteAction(() => deleteFavor(favor.id!)),
              ]}
            >
              <div className={`row ${done ? "done" : ""}`}>
                <button
                  type="button"
                  className="btn icon check"
                  aria-label={done ? `Not done yet: ${favor.what}` : `Done: ${favor.what}`}
                  aria-pressed={done}
                  onClick={() => setFavorDone(favor.id!, !done)}
                >
                  {done && <Icon name="check" />}
                </button>
                <span className="grow">
                  <span
                    className="title"
                    style={done ? { textDecoration: "line-through" } : undefined}
                  >
                    {favor.what}
                  </span>
                  <br />
                  <span className="meta">
                    {done
                      ? `Done ${formatDate(favor.doneAt!)}`
                      : theyOweMe
                        ? `${name} owes you`
                        : `You owe ${name}`}
                  </span>
                </span>
                {done ? (
                  <button
                    type="button"
                    className="btn icon ghost danger"
                    aria-label={`Delete ${favor.what}`}
                    data-feel="trash"
                    onClick={() => deleteFavor(favor.id!)}
                  >
                    <Icon name="close" />
                  </button>
                ) : (
                  theyOweMe && (
                    <button type="button" className="btn ghost" onClick={() => setNudging(favor)}>
                      Nudge
                    </button>
                  )
                )}
              </div>
            </SwipeRow>
          );
        })}
      </div>
      {nudging && person && (
        <NudgeSheet
          person={person}
          amountCents={0}
          currency="USD"
          favor={nudging.what}
          onClose={() => setNudging(null)}
        />
      )}
    </>
  );
}

const IDEAS = ["a coffee", "a ride to the airport", "dinner", "help moving", "a week of dishes"];

export function AddFavorModal({
  personId,
  name,
  onClose,
}: {
  personId: number;
  name: string;
  onClose: () => void;
}) {
  const [direction, setDirection] = useState<DebtDirection>("owedToMe");
  const [what, setWhat] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!what.trim()) return;
    await addFavor(personId, direction, what);
    onClose();
  }

  return (
    <Modal title="Add a favor" onClose={onClose}>
      <form onSubmit={save}>
        <div className="field">
          <Segmented
            label="Who owes who"
            value={direction}
            options={[
              { value: "owedToMe", label: `${name} owes me` },
              { value: "iOwe", label: `I owe ${name}` },
            ]}
            onChange={setDirection}
          />
        </div>
        <div className="field">
          <label htmlFor="favor-what">What?</label>
          <input
            id="favor-what"
            autoFocus
            maxLength={120}
            value={what}
            onChange={(e) => setWhat(e.target.value)}
            placeholder="Anything but money"
          />
          <div className="chip-list">
            {IDEAS.map((idea) => (
              <button
                type="button"
                key={idea}
                className={`chip ${what === idea ? "active" : ""}`}
                onClick={() => setWhat(idea)}
              >
                {idea}
              </button>
            ))}
          </div>
        </div>
        <button className="btn primary block" disabled={!what.trim()}>
          Save favor
        </button>
      </form>
    </Modal>
  );
}
