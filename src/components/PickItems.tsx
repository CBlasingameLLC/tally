import { useState } from "react";
import { ME_ID } from "../db/models";
import { formatDate, formatMoney } from "../lib/format";
import type { SplitMessage } from "../lib/messages";
import { picksCeilingCents, splitTotalCents } from "../lib/split";
import { Hero } from "./Hero";
import { smooth } from "../lib/smooth";

export function pickedNames(message: SplitMessage, itemIds: string[]): string {
  return message.items
    .filter((i) => itemIds.includes(i.id))
    .map((i) => i.description)
    .join(", ");
}

/** A friend's receipt: tap what you had and it slides to your side. */
export function PickItems({
  message,
  myName,
  onSend,
}: {
  message: SplitMessage;
  myName?: string;
  onSend: (participantId: number, itemIds: string[]) => void;
}) {
  // ME_ID here is whoever sent it; they pick on their own phone.
  const guests = message.people.filter((p) => p.id !== ME_ID);
  const [who, setWho] = useState<number | undefined>(
    () =>
      (guests.length === 1
        ? guests[0]
        : guests.find((p) => p.name.toLowerCase() === myName?.toLowerCase())
      )?.id,
  );
  const [picked, setPicked] = useState<string[]>([]);
  const money = (cents: number) => formatMoney(cents, message.currency);
  const toggle = (id: string) =>
    setPicked((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));

  return (
    <>
      <Hero
        net="Pull yours over"
        sub={`${message.from.name} is splitting ${money(splitTotalCents(message))} from ${formatDate(message.date)}. Tap everything you had, shared things too.`}
      />
      {guests.length > 1 && (
        <section className="card">
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Which one are you?</label>
            <div className="chip-list">
              {guests.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  className={`chip ${who === p.id ? "active" : ""}`}
                  aria-pressed={who === p.id}
                  onClick={() => setWho(p.id)}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}
      <div className="list" ref={smooth}>
        {message.items.map((item) => (
          <button
            type="button"
            key={item.id}
            className="pick"
            aria-pressed={picked.includes(item.id)}
            onClick={() => toggle(item.id)}
          >
            <b>{item.description}</b>
            <span>{money(item.amountCents)}</span>
          </button>
        ))}
      </div>
      <div className="tally-bar">
        <div className="total">
          <span>
            Your side, at most
            <br />
            <span className="hint">with tax and tip</span>
          </span>
          <b>{money(picksCeilingCents(message, picked))}</b>
        </div>
        <button
          className="btn primary big block"
          disabled={who === undefined || picked.length === 0}
          onClick={() => onSend(who!, picked)}
        >
          {who === undefined ? "Say which one you are" : `Send to ${message.from.name}`}
        </button>
      </div>
    </>
  );
}
