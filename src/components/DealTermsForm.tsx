import { useState } from "react";
import type { DealTerms } from "../db/models";
import { PERK_IDEAS } from "../lib/deal";
import {
  formatPercent,
  fromDateInputValue,
  parseMoneyToCents,
  parseRatePercent,
  toDateInputValue,
} from "../lib/format";

interface Props {
  initial: DealTerms;
  submitLabel: string;
  onSubmit: (terms: DealTerms, note: string) => Promise<void> | void;
}

/** The terms on the table: money, interest, a deadline, and anything else
 *  you can talk them into. Used for a first offer and for counters. */
export function DealTermsForm({ initial, submitLabel, onSubmit }: Props) {
  const [amount, setAmount] = useState(
    initial.amountCents > 0 ? (initial.amountCents / 100).toFixed(2) : "",
  );
  const [description, setDescription] = useState(initial.description ?? "");
  const [rate, setRate] = useState(
    initial.interestRate ? formatPercent(initial.interestRate).replace("%", "") : "",
  );
  const [due, setDue] = useState(initial.dueDate ? toDateInputValue(initial.dueDate) : "");
  const [perk, setPerk] = useState(initial.perk ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseMoneyToCents(amount);
    if (!amountCents || amountCents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    const terms: DealTerms = {
      ...initial,
      amountCents,
      description,
      interestType: "none",
      interestRate: undefined,
      compoundPeriodsPerYear: undefined,
      dueDate: undefined,
      perk,
    };
    // A blank or zero rate just means no interest.
    if (rate.trim() && Number(rate) !== 0) {
      const parsed = parseRatePercent(rate);
      if ("error" in parsed) {
        setError(parsed.error);
        return;
      }
      terms.interestType = initial.interestType === "compound" ? "compound" : "simple";
      terms.interestRate = parsed.rate;
      terms.compoundPeriodsPerYear = initial.compoundPeriodsPerYear;
    }
    if (due) {
      const dueDate = fromDateInputValue(due);
      if (dueDate < fromDateInputValue(toDateInputValue(Date.now()))) {
        setError("The pay-back date has already passed.");
        return;
      }
      terms.dueDate = dueDate;
    }
    setError("");
    await onSubmit(terms, note);
  }

  return (
    <form onSubmit={submit}>
      <div className="field">
        <label htmlFor="deal-amount">Amount ({initial.currency})</label>
        <input
          id="deal-amount"
          className="num"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
        />
      </div>
      <div className="field">
        <label htmlFor="deal-desc">What for?</label>
        <input
          id="deal-desc"
          maxLength={120}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Concert tickets"
        />
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="deal-due">Pay back by</label>
          <input
            id="deal-due"
            type="date"
            min={toDateInputValue(Date.now())}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </div>
        <div className="field" style={{ flex: "0 0 110px" }}>
          <label htmlFor="deal-rate">Interest %/yr</label>
          <input
            id="deal-rate"
            className="num"
            inputMode="decimal"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            placeholder="None"
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor="deal-perk">Sweeten it</label>
        <input
          id="deal-perk"
          maxLength={120}
          value={perk}
          onChange={(e) => setPerk(e.target.value)}
          placeholder="Anything but money"
        />
        <div className="chip-list">
          {PERK_IDEAS.map((idea) => (
            <button
              type="button"
              key={idea}
              className={`chip ${perk === idea ? "active" : ""}`}
              onClick={() => setPerk(perk === idea ? "" : idea)}
            >
              {idea}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="deal-note">Say something</label>
        <input
          id="deal-note"
          maxLength={280}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional"
        />
      </div>
      {error && <p className="error" style={{ marginBottom: 12 }}>{error}</p>}
      <button className="btn primary block">{submitLabel}</button>
    </form>
  );
}
