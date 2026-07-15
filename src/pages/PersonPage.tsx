import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Header } from "../components/Header";
import { Modal } from "../components/Modal";
import { DisclaimerNote } from "../components/Disclaimer";
import { BalanceChart } from "../components/BalanceChart";
import { StatGrid } from "../components/StatGrid";
import { deletePerson, updatePerson, usePerson } from "../features/people/api";
import { addDebt, useDebtsForPerson } from "../features/debts/api";
import { addReceipt } from "../features/receipts/api";
import { ReceiptCapture, type CapturedReceipt } from "../components/ReceiptCapture";
import {
  debtOutstandingCents,
  usePaymentsTotal,
  usePersonBalanceBreakdown,
  usePersonNetCents,
} from "../features/balances";
import { usePersonStats } from "../features/stats";
import { useSettings } from "../features/settings";
import { formatMoney, formatDate, parseMoneyToCents } from "../lib/format";
import type { Debt, DebtDirection, InterestType, Person } from "../db/models";

function DebtRow({ debt, currency }: { debt: Debt; currency: string }) {
  const paid = usePaymentsTotal(debt.id) ?? 0;
  const forgiven = debt.status === "forgiven";
  const outstanding = debtOutstandingCents(debt, paid, debt.forgivenAt ?? Date.now());
  const settled = debt.status === "settled";
  return (
    <Link className="row" to={`/debt/${debt.id}`} style={forgiven ? { opacity: 0.6 } : undefined}>
      <span className="grow">
        <span className="title">
          {debt.description || (debt.direction === "owedToMe" ? "Loan" : "Borrowed")}
        </span>
        <br />
        <span className="meta">
          {debt.direction === "owedToMe" ? "They owe you" : "You owe them"}
          {debt.interestType !== "none" && " · interest"}
          {settled && " · settled"}
          {forgiven && " · ⛓️‍💥 forgiven"}
        </span>
      </span>
      <span
        className={`amount ${settled || forgiven ? "" : debt.direction === "owedToMe" ? "pos" : "neg"}`}
        style={forgiven ? { textDecoration: "line-through" } : undefined}
      >
        {formatMoney(outstanding, currency)}
      </span>
    </Link>
  );
}

export function PersonPage() {
  const { id } = useParams();
  const personId = id ? Number(id) : undefined;
  const person = usePerson(personId);
  const debts = useDebtsForPerson(personId);
  const net = usePersonNetCents(personId) ?? 0;
  const breakdown = usePersonBalanceBreakdown(personId);
  const stats = usePersonStats(personId);
  const settings = useSettings();
  const currency = settings?.defaultCurrency ?? "USD";
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);

  if (personId === undefined) return null;

  async function remove() {
    if (!person) return;
    if (
      confirm(
        `Delete ${person.name} and all their debts? This can't be undone.`,
      )
    ) {
      await deletePerson(personId!);
      navigate("/");
    }
  }

  return (
    <div className="app">
      <Header
        title={person?.name ?? "Person"}
        back
        right={
          person && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => setEditing(true)}
            >
              Edit
            </button>
          )
        }
      />
      <main className="app-main">
        <section className="card summary-card">
          <div className={`net ${net === 0 ? "" : net > 0 ? "pos" : "neg"}`}>
            {formatMoney(Math.abs(net), currency)}
          </div>
          <div className="sub">
            {net === 0
              ? "Settled up"
              : net > 0
                ? `${person?.name ?? "They"} owes you`
                : `You owe ${person?.name ?? "them"}`}
          </div>
        </section>

        {breakdown && breakdown.trips.length > 0 && (
          <section className="card">
            <div className="section-title">Breakdown</div>
            <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}>
              <span className="muted">Direct</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>
                {formatMoney(Math.abs(breakdown.directCents), currency)}
              </span>
            </div>
            {breakdown.trips.map((t) => (
              <Link
                key={t.tripId}
                to={`/trip/${t.tripId}`}
                style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}
              >
                <span className="muted">{t.tripName}</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatMoney(Math.abs(t.netCents), currency)}
                </span>
              </Link>
            ))}
          </section>
        )}

        {stats && (
          <section className="card">
            <div className="section-title">Stats</div>
            <StatGrid totals={stats.totals} currency={currency} />
            <div style={{ marginTop: 14 }}>
              <BalanceChart points={stats.history} currency={currency} />
            </div>
          </section>
        )}

        <div className="section-title">Debts</div>
        {debts && debts.length > 0 ? (
          <div className="list">
            {debts.map((d) => (
              <DebtRow key={d.id} debt={d} currency={currency} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <div className="big">🧾</div>
            <p>No debts logged yet.</p>
          </div>
        )}

        <button className="btn primary block" onClick={() => setAdding(true)}>
          + Add a debt
        </button>

        <button className="btn danger block" onClick={remove}>
          Delete person
        </button>
      </main>

      {adding && (
        <AddDebtModal
          personId={personId}
          currency={currency}
          onClose={() => setAdding(false)}
        />
      )}
      {editing && person && (
        <EditPersonModal person={person} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

function EditPersonModal({
  person,
  onClose,
}: {
  person: Person;
  onClose: () => void;
}) {
  const [name, setName] = useState(person.name);
  const [note, setNote] = useState(person.note ?? "");

  async function save() {
    if (!name.trim()) return;
    await updatePerson(person.id!, {
      name: name.trim(),
      note: note.trim() || undefined,
    });
    onClose();
  }

  return (
    <Modal title="Edit person" onClose={onClose}>
      <div className="field">
        <label htmlFor="edit-name">Name</label>
        <input
          id="edit-name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
        />
      </div>
      <div className="field">
        <label htmlFor="edit-note">Note (optional)</label>
        <input
          id="edit-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <button type="button" className="btn primary block" onClick={save}>
        Save changes
      </button>
    </Modal>
  );
}

function AddDebtModal({
  personId,
  currency,
  onClose,
}: {
  personId: number;
  currency: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [direction, setDirection] = useState<DebtDirection>("owedToMe");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [interestType, setInterestType] = useState<InterestType>("none");
  const [ratePercent, setRatePercent] = useState("");
  const [periods, setPeriods] = useState("12");
  const [receipt, setReceipt] = useState<CapturedReceipt | null>(null);
  const [error, setError] = useState("");

  function onReceipt(captured: CapturedReceipt) {
    setReceipt(captured);
    const { amountCents, merchant } = captured.extracted;
    if (amountCents && !amount) setAmount((amountCents / 100).toFixed(2));
    if (merchant && !description) setDescription(merchant);
  }

  async function save() {
    const principalCents = parseMoneyToCents(amount);
    if (!principalCents || principalCents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    const rate =
      interestType === "none" ? undefined : Number(ratePercent) / 100 || 0;
    const id = await addDebt({
      personId,
      direction,
      principalCents,
      currency,
      openedAt: Date.now(),
      description: description.trim() || undefined,
      interestType,
      interestRate: rate,
      compoundPeriodsPerYear:
        interestType === "compound" ? Number(periods) || 12 : undefined,
    });
    if (receipt) {
      await addReceipt({
        debtId: id,
        imageBlob: receipt.blob,
        extracted: receipt.extracted,
      });
    }
    onClose();
    navigate(`/debt/${id}`);
  }

  return (
    <Modal title="Add a debt" onClose={onClose}>
      <div className="field">
        <label>Direction</label>
        <div className="segmented">
          <button
            className={direction === "owedToMe" ? "active" : ""}
            onClick={() => setDirection("owedToMe")}
          >
            They owe me
          </button>
          <button
            className={direction === "iOwe" ? "active" : ""}
            onClick={() => setDirection("iOwe")}
          >
            I owe them
          </button>
        </div>
      </div>

      <div className="field">
        <label htmlFor="amount">Amount</label>
        <input
          id="amount"
          className="num"
          inputMode="decimal"
          autoFocus
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
        />
      </div>

      <div className="field">
        <label htmlFor="desc">Description (optional)</label>
        <input
          id="desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Concert tickets"
        />
      </div>

      <div className="field">
        <label>Interest</label>
        <div className="segmented">
          <button
            className={interestType === "none" ? "active" : ""}
            onClick={() => setInterestType("none")}
          >
            None
          </button>
          <button
            className={interestType === "simple" ? "active" : ""}
            onClick={() => setInterestType("simple")}
          >
            Simple
          </button>
          <button
            className={interestType === "compound" ? "active" : ""}
            onClick={() => setInterestType("compound")}
          >
            Compound
          </button>
        </div>
      </div>

      {interestType !== "none" && (
        <>
          <div className="field-row">
            <div className="field">
              <label htmlFor="rate">Annual rate (%)</label>
              <input
                id="rate"
                className="num"
                inputMode="decimal"
                value={ratePercent}
                onChange={(e) => setRatePercent(e.target.value)}
                placeholder="5"
              />
            </div>
            {interestType === "compound" && (
              <div className="field">
                <label htmlFor="periods">Compounds/yr</label>
                <input
                  id="periods"
                  className="num"
                  inputMode="numeric"
                  value={periods}
                  onChange={(e) => setPeriods(e.target.value)}
                  placeholder="12"
                />
              </div>
            )}
          </div>
          <DisclaimerNote />
        </>
      )}

      <ReceiptCapture onCapture={onReceipt} />

      {error && <p style={{ color: "var(--negative)" }}>{error}</p>}

      <button className="btn primary block" onClick={save} style={{ marginTop: 12 }}>
        Save debt
      </button>
    </Modal>
  );
}
