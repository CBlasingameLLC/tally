import { useEffect, useState } from "react";
import { findSender } from "../features/identity";
import { addPerson, usePeople } from "../features/people/api";
import type { Sender } from "../lib/messages";

/** null = add them as someone new. */
export type SenderChoice = number | null;

/**
 * Work out which person on this phone a link came from. Recognizes anyone
 * who's sent one before; otherwise guesses by name and lets the user correct
 * it. `known` is true when there's nothing to ask.
 */
export function useSenderChoice(from: Sender | undefined): {
  ready: boolean;
  known: boolean;
  choice: SenderChoice;
  setChoice: (choice: SenderChoice) => void;
  /** The chosen person's id, adding them if they're new. */
  resolve: () => Promise<number>;
} {
  const people = usePeople();
  const [known, setKnown] = useState<number | null | undefined>();
  const [picked, setPicked] = useState<SenderChoice>();
  const uid = from?.uid;

  useEffect(() => {
    if (!from) return;
    let current = true;
    findSender(from).then((person) => {
      if (current) setKnown(person?.id ?? null);
    });
    return () => {
      current = false;
    };
    // Only the uid identifies a sender; `from` is a new object every render.
  }, [uid]);

  const sameName = people?.find(
    (p) => !p.remoteUid && p.name.toLowerCase() === from?.name.toLowerCase(),
  );
  const choice = known ?? (picked !== undefined ? picked : (sameName?.id ?? null));

  return {
    ready: people !== undefined && known !== undefined,
    known: typeof known === "number",
    choice,
    setChoice: setPicked,
    resolve: async () => choice ?? (await addPerson(from!.name)),
  };
}

export function SenderPicker({
  from,
  choice,
  onChange,
}: {
  from: Sender;
  choice: SenderChoice;
  onChange: (choice: SenderChoice) => void;
}) {
  const people = usePeople();
  // Nobody to mix them up with.
  if (!people || people.length === 0) return null;
  return (
    <section className="card field">
      <label>Who's {from.name} on your phone?</label>
      <div className="chip-list">
        <button
          type="button"
          className={`chip ${choice === null ? "active" : ""}`}
          aria-pressed={choice === null}
          onClick={() => onChange(null)}
        >
          Someone new
        </button>
        {people.map((p) => (
          <button
            type="button"
            key={p.id}
            className={`chip ${choice === p.id ? "active" : ""}`}
            aria-pressed={choice === p.id}
            onClick={() => onChange(p.id!)}
          >
            {p.name}
          </button>
        ))}
      </div>
    </section>
  );
}
