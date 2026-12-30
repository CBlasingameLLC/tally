import { useState } from "react";
import type { DebtDirection, Repeat } from "../db/models";
import { addRepeat, deleteRepeat, useRepeatsForPerson } from "../features/repeats/api";
import {
  formatDate,
  formatMoney,
  fromDateInputValue,
  parseMoneyToCents,
  toDateInputValue,
} from "../lib/format";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { smooth } from "../lib/smooth";
import { Segmented } from "./Segmented";
import { feel } from "../lib/feel";

const EVERY: Record<Repeat["every"], string> = {
  weekly: "week",
  monthly: "month",
  yearly: "year",
};

/** Tabs that add themselves: rent, a shared subscription. */
export function RepeatsCard({ personId, name }: { personId: number; name: string }) {
  const repeats = useRepeatsForPerson(personId);
  if (!repeats || repeats.length === 0) return null;

  async function stop(repeat: Repeat) {
    if (confirm(`Stop adding ${repeat.description}? What's already on the tab stays.`)) {
      feel("trash");
      await deleteRepeat(repeat.id!);
    }
  }

  return (
    <>
      <div className="section-title">Repeats</div>
      <div className="list" ref={smooth}>
        {repeats.map((repeat) => (
          <div className="row" key={repeat.id}>
            <span className="avatar">
              <Icon name="repeat" size={22} />
            </span>
            <span className="grow">
              <span className="title">{repeat.description}</span>
              <br />
              <span className="meta">
                {repeat.direction === "owedToMe" ? `${name} owes you` : `You owe ${name}`}{" "}
                {formatMoney(repeat.amountCents, repeat.currency)} a {EVERY[repeat.every]}, next{" "}
                {formatDate(repeat.nextAt)}
              </span>
            </span>
            <button type="button" className="btn ghost danger" onClick={() => stop(repeat)}>
              Stop
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

export function AddRepeatModal({
  personId,
  name,
  currency,
  onClose,
}: {
  personId: number;
  name: string;
  currency: string;
  onClose: () => void;
}) {
  const [direction, setDirection] = useState<DebtDirection>("owedToMe");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [every, setEvery] = useState<Repeat["every"]>("monthly");
  const [startsOn, setStartsOn] = useState(toDateInputValue(Date.now()));
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseMoneyToCents(amount);
    if (!amountCents || amountCents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (!description.trim()) {
      setError("Say what it's for.");
      return;
    }
    if (!startsOn || fromDateInputValue(startsOn) < fromDateInputValue(toDateInputValue(Date.now()))) {
      setError("Pick a first day that's today or later.");
      return;
    }
    await addRepeat({
      personId,
      direction,
      amountCents,
      currency,
      description: description.trim(),
      every,
      startsOn: fromDateInputValue(startsOn),
    });
    onClose();
  }

  return (
    <Modal title="Add something that repeats" onClose={onClose}>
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
          <label htmlFor="repeat-what">What for?</label>
          <input
            id="repeat-what"
            autoFocus
            maxLength={100}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Rent"
          />
        </div>
        <div className="field">
          <label htmlFor="repeat-amount">Amount each time ({currency})</label>
          <input
            id="repeat-amount"
            className="num"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
          />
        </div>
        <div className="field">
          <label>Every</label>
          <Segmented
            label="How often"
            value={every}
            options={(Object.keys(EVERY) as Repeat["every"][]).map((value) => ({
              value,
              label: EVERY[value][0].toUpperCase() + EVERY[value].slice(1),
            }))}
            onChange={setEvery}
          />
        </div>
        <div className="field">
          <label htmlFor="repeat-start">First one on</label>
          <input
            id="repeat-start"
            type="date"
            min={toDateInputValue(Date.now())}
            value={startsOn}
            onChange={(e) => setStartsOn(e.target.value)}
          />
        </div>
        <p className="hint" style={{ marginBottom: 14 }}>
          It goes on the tab by itself the next time you open the app on or after the day.
        </p>
        {error && <p className="error" style={{ marginBottom: 12 }}>{error}</p>}
        <button className="btn primary block">Save</button>
      </form>
    </Modal>
  );
}
