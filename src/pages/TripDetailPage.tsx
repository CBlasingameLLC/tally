import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Header } from "../components/Header";
import { Modal } from "../components/Modal";
import { ReceiptCapture, type CapturedReceipt } from "../components/ReceiptCapture";
import { addPerson } from "../features/people/api";
import {
  addReceipt,
  receiptObjectUrl,
  useReceiptForTripExpense,
} from "../features/receipts/api";
import { useSettings } from "../features/settings";
import {
  addTripExpense,
  addTripParticipant,
  addTripSettlement,
  deleteTrip,
  deleteTripExpense,
  participantLabel,
  removeTripParticipant,
  setTripStatus,
  updateTrip,
  useParticipantOptions,
  useTrip,
  useTripExpenses,
  useTripParticipantNets,
  useTripSuggestedSettlements,
  type ParticipantOption,
} from "../features/trips/api";
import {
  formatDate,
  formatMoney,
  fromDateInputValue,
  parseMoneyToCents,
  toDateInputValue,
} from "../lib/format";
import { equalSplit } from "../lib/tripSplit";
import type { ParticipantNet, SuggestedSettlement } from "../lib/tripSplit";
import { ME_ID, type SplitMode, type Trip, type TripExpense, type TripExpenseSplit } from "../db/models";

export function TripDetailPage() {
  const { id } = useParams();
  const tripId = id ? Number(id) : undefined;
  const trip = useTrip(tripId);
  const expenses = useTripExpenses(tripId);
  const nets = useTripParticipantNets(tripId);
  const suggested = useTripSuggestedSettlements(tripId);
  const options = useParticipantOptions();
  const settings = useSettings();
  const currency = settings?.defaultCurrency ?? trip?.currency ?? "USD";
  const [editing, setEditing] = useState(false);
  const [addingExpense, setAddingExpense] = useState(false);
  const [recording, setRecording] = useState(false);

  if (tripId === undefined) return null;
  if (!trip) return null;

  const isParticipant = trip.participantIds.includes(ME_ID);
  const myNet = nets?.find((n) => n.participantId === ME_ID)?.netCents ?? 0;
  const totalSpend = expenses?.reduce((s, e) => s + e.totalCents, 0) ?? 0;

  async function toggleStatus() {
    await setTripStatus(tripId!, trip!.status === "active" ? "settled" : "active");
  }

  return (
    <div className="app">
      <Header
        title={trip.name}
        back
        right={
          <button className="btn ghost" onClick={() => setEditing(true)}>
            Edit
          </button>
        }
      />
      <main className="app-main">
        <section className="card summary-card">
          {isParticipant ? (
            <>
              <div className={`net ${myNet === 0 ? "" : myNet > 0 ? "pos" : "neg"}`}>
                {formatMoney(Math.abs(myNet), currency)}
              </div>
              <div className="sub">
                {myNet === 0
                  ? "You're settled up on this trip"
                  : myNet > 0
                    ? "owed to you, on this trip"
                    : "you owe, on this trip"}
              </div>
            </>
          ) : (
            <>
              <div className="net">{formatMoney(totalSpend, currency)}</div>
              <div className="sub">total spend · you're not a participant</div>
            </>
          )}
          {trip.status === "settled" && (
            <div style={{ marginTop: 8 }}>
              <span className="pill">Settled</span>
            </div>
          )}
        </section>

        <div className="section-title">Participants</div>
        <div className="list">
          {trip.participantIds.map((pid) => (
            <ParticipantRow
              key={pid}
              participantId={pid}
              netCents={nets?.find((n) => n.participantId === pid)?.netCents ?? 0}
              currency={currency}
              options={options}
            />
          ))}
        </div>

        {suggested && suggested.length > 0 && (
          <>
            <div className="section-title">Settle up</div>
            <div className="list">
              {suggested.map((s, i) => (
                <SuggestedSettlementRow
                  key={i}
                  tripId={tripId}
                  settlement={s}
                  options={options}
                  currency={currency}
                />
              ))}
            </div>
          </>
        )}

        <div className="section-title">Expenses</div>
        {expenses && expenses.length > 0 ? (
          <div className="list">
            {expenses.map((e) => (
              <ExpenseRow key={e.id} expense={e} currency={currency} options={options} />
            ))}
          </div>
        ) : (
          <p className="muted" style={{ textAlign: "center" }}>
            No expenses logged yet.
          </p>
        )}

        <button className="btn primary block" onClick={() => setAddingExpense(true)}>
          + Add expense
        </button>
        <button className="btn block" onClick={() => setRecording(true)}>
          Record a settlement
        </button>
        <button className="btn block" onClick={toggleStatus}>
          {trip.status === "active" ? "Mark trip settled" : "Reopen trip"}
        </button>
      </main>

      {addingExpense && (
        <AddExpenseModal
          tripId={tripId}
          participantIds={trip.participantIds}
          currency={currency}
          options={options}
          onClose={() => setAddingExpense(false)}
        />
      )}
      {recording && (
        <RecordSettlementModal
          tripId={tripId}
          participantIds={trip.participantIds}
          currency={currency}
          options={options}
          onClose={() => setRecording(false)}
        />
      )}
      {editing && (
        <EditTripModal
          trip={trip}
          nets={nets}
          options={options}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function ParticipantRow({
  participantId,
  netCents,
  currency,
  options,
}: {
  participantId: number;
  netCents: number;
  currency: string;
  options: ParticipantOption[] | undefined;
}) {
  const label = participantLabel(participantId, options);
  return (
    <div className="row" style={{ cursor: "default" }}>
      <span className="avatar">{label[0]?.toUpperCase() ?? "?"}</span>
      <span className="grow">
        <span className="title">{label}</span>
      </span>
      <span className={`amount ${netCents === 0 ? "" : netCents > 0 ? "pos" : "neg"}`}>
        {netCents === 0 ? "Settled" : formatMoney(Math.abs(netCents), currency)}
      </span>
    </div>
  );
}

function SuggestedSettlementRow({
  tripId,
  settlement,
  options,
  currency,
}: {
  tripId: number;
  settlement: SuggestedSettlement;
  options: ParticipantOption[] | undefined;
  currency: string;
}) {
  const [busy, setBusy] = useState(false);

  async function record() {
    setBusy(true);
    try {
      await addTripSettlement(
        tripId,
        settlement.fromParticipantId,
        settlement.toParticipantId,
        settlement.amountCents,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row" style={{ cursor: "default" }}>
      <span className="grow">
        <span className="title">
          {participantLabel(settlement.fromParticipantId, options)} →{" "}
          {participantLabel(settlement.toParticipantId, options)}
        </span>
      </span>
      <span className="amount">{formatMoney(settlement.amountCents, currency)}</span>
      <button className="btn ghost" onClick={record} disabled={busy}>
        {busy ? "…" : "Record"}
      </button>
    </div>
  );
}

function ExpenseRow({
  expense,
  currency,
  options,
}: {
  expense: TripExpense;
  currency: string;
  options: ParticipantOption[] | undefined;
}) {
  const receipt = useReceiptForTripExpense(expense.id);
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    if (!receipt) {
      setUrl(undefined);
      return;
    }
    const objectUrl = receiptObjectUrl(receipt.imageBlob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [receipt]);

  const payer = participantLabel(expense.paidByParticipantId, options);

  return (
    <div className="row" style={{ cursor: "default" }}>
      {url && (
        <img
          src={url}
          alt="Receipt"
          style={{
            width: 44,
            height: 44,
            objectFit: "cover",
            borderRadius: 8,
            border: "1px solid var(--border)",
            flexShrink: 0,
          }}
        />
      )}
      <span className="grow">
        <span className="title">{expense.description || "Expense"}</span>
        <br />
        <span className="meta">
          {formatDate(expense.date)} · paid by {payer} · split{" "}
          {expense.splits.length} way{expense.splits.length === 1 ? "" : "s"}
        </span>
      </span>
      <span className="amount">{formatMoney(expense.totalCents, currency)}</span>
      <button
        className="btn ghost danger"
        aria-label="Delete expense"
        onClick={() => expense.id && deleteTripExpense(expense.id)}
      >
        ✕
      </button>
    </div>
  );
}

function AddExpenseModal({
  tripId,
  participantIds,
  currency,
  options,
  onClose,
}: {
  tripId: number;
  participantIds: number[];
  currency: string;
  options: ParticipantOption[] | undefined;
  onClose: () => void;
}) {
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(toDateInputValue(Date.now()));
  const [paidBy, setPaidBy] = useState<number>(
    participantIds.includes(ME_ID) ? ME_ID : participantIds[0],
  );
  const [splitAmong, setSplitAmong] = useState<number[]>(participantIds);
  const [splitMode, setSplitMode] = useState<SplitMode>("equal");
  const [customAmounts, setCustomAmounts] = useState<Record<number, string>>({});
  const [receipt, setReceipt] = useState<CapturedReceipt | null>(null);
  const [error, setError] = useState("");

  const totalCents = parseMoneyToCents(amount) ?? 0;
  const participantOptions = options?.filter((o) => participantIds.includes(o.id));

  function toggleSplit(id: number) {
    setSplitAmong((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function useCustomSplit() {
    setSplitMode("custom");
    if (Object.keys(customAmounts).length === 0 && totalCents > 0) {
      const seed = equalSplit(totalCents, splitAmong);
      const next: Record<number, string> = {};
      for (const s of seed) next[s.participantId] = (s.amountCents / 100).toFixed(2);
      setCustomAmounts(next);
    }
  }

  function onReceipt(captured: CapturedReceipt) {
    setReceipt(captured);
    const { amountCents, merchant } = captured.extracted;
    if (amountCents && !amount) setAmount((amountCents / 100).toFixed(2));
    if (merchant && !description) setDescription(merchant);
  }

  async function save() {
    if (!description.trim()) {
      setError("What was this expense for?");
      return;
    }
    if (!totalCents || totalCents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (splitAmong.length === 0) {
      setError("Split it among at least one person.");
      return;
    }

    let splits: TripExpenseSplit[];
    if (splitMode === "equal") {
      splits = equalSplit(totalCents, splitAmong);
    } else {
      splits = splitAmong.map((id) => ({
        participantId: id,
        amountCents: parseMoneyToCents(customAmounts[id] ?? "") ?? 0,
      }));
      const sum = splits.reduce((s, x) => s + x.amountCents, 0);
      if (sum !== totalCents) {
        setError(
          `Custom shares add up to ${formatMoney(sum, currency)}, not ${formatMoney(totalCents, currency)}.`,
        );
        return;
      }
    }

    const expenseId = await addTripExpense({
      tripId,
      description,
      totalCents,
      paidByParticipantId: paidBy,
      date: fromDateInputValue(date),
      splitMode,
      splits,
    });
    if (receipt) {
      await addReceipt({
        tripExpenseId: expenseId,
        imageBlob: receipt.blob,
        extracted: receipt.extracted,
      });
    }
    onClose();
  }

  return (
    <Modal title="Add expense" onClose={onClose}>
      <div className="field">
        <label htmlFor="exp-desc">What was it for?</label>
        <input
          id="exp-desc"
          autoFocus
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Ubers"
        />
      </div>
      <div className="field">
        <label htmlFor="exp-amount">Total amount</label>
        <input
          id="exp-amount"
          className="num"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
        />
      </div>
      <div className="field">
        <label htmlFor="exp-date">Date</label>
        <input
          id="exp-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="field">
        <label>Paid by</label>
        <div className="chip-list">
          {participantOptions?.map((o) => (
            <button
              type="button"
              key={o.id}
              className={`chip ${paidBy === o.id ? "active" : ""}`}
              onClick={() => setPaidBy(o.id)}
            >
              {o.name}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Split among</label>
        <div className="chip-list">
          {participantOptions?.map((o) => (
            <button
              type="button"
              key={o.id}
              className={`chip ${splitAmong.includes(o.id) ? "active" : ""}`}
              onClick={() => toggleSplit(o.id)}
            >
              {o.name}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>How to split</label>
        <div className="segmented">
          <button
            type="button"
            className={splitMode === "equal" ? "active" : ""}
            onClick={() => setSplitMode("equal")}
          >
            Equal
          </button>
          <button
            type="button"
            className={splitMode === "custom" ? "active" : ""}
            onClick={useCustomSplit}
          >
            Custom
          </button>
        </div>
      </div>
      {splitMode === "custom" && (
        <div className="field">
          {splitAmong.map((id) => (
            <div className="field-row" key={id} style={{ marginBottom: 8 }}>
              <span className="muted" style={{ alignSelf: "center", flex: "0 0 90px" }}>
                {participantLabel(id, options)}
              </span>
              <input
                className="num"
                inputMode="decimal"
                value={customAmounts[id] ?? ""}
                onChange={(e) =>
                  setCustomAmounts((prev) => ({ ...prev, [id]: e.target.value }))
                }
                placeholder="0.00"
              />
            </div>
          ))}
        </div>
      )}
      <ReceiptCapture onCapture={onReceipt} />
      {error && <p style={{ color: "var(--negative)" }}>{error}</p>}
      <button className="btn primary block" onClick={save} style={{ marginTop: 12 }}>
        Save expense
      </button>
    </Modal>
  );
}

function RecordSettlementModal({
  tripId,
  participantIds,
  currency,
  options,
  onClose,
}: {
  tripId: number;
  participantIds: number[];
  currency: string;
  options: ParticipantOption[] | undefined;
  onClose: () => void;
}) {
  const [from, setFrom] = useState<number>(participantIds[0]);
  const [to, setTo] = useState<number>(participantIds[1] ?? participantIds[0]);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(toDateInputValue(Date.now()));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const participantOptions = options?.filter((o) => participantIds.includes(o.id));

  async function save() {
    const cents = parseMoneyToCents(amount);
    if (!cents || cents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (from === to) {
      setError("Pick two different people.");
      return;
    }
    await addTripSettlement(tripId, from, to, cents, fromDateInputValue(date), note);
    onClose();
  }

  return (
    <Modal title="Record a settlement" onClose={onClose}>
      <div className="field">
        <label>Who paid</label>
        <div className="chip-list">
          {participantOptions?.map((o) => (
            <button
              type="button"
              key={o.id}
              className={`chip ${from === o.id ? "active" : ""}`}
              onClick={() => setFrom(o.id)}
            >
              {o.name}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Who received it</label>
        <div className="chip-list">
          {participantOptions?.map((o) => (
            <button
              type="button"
              key={o.id}
              className={`chip ${to === o.id ? "active" : ""}`}
              onClick={() => setTo(o.id)}
            >
              {o.name}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="settle-amount">Amount</label>
        <input
          id="settle-amount"
          className="num"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
        />
      </div>
      <div className="field">
        <label htmlFor="settle-date">Date</label>
        <input
          id="settle-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="settle-note">Note (optional)</label>
        <input
          id="settle-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Venmo"
        />
      </div>
      {error && <p style={{ color: "var(--negative)" }}>{error}</p>}
      <button className="btn primary block" onClick={save}>
        Save settlement
      </button>
    </Modal>
  );
}

function EditTripModal({
  trip,
  nets,
  options,
  onClose,
}: {
  trip: Trip;
  nets: ParticipantNet[] | undefined;
  options: ParticipantOption[] | undefined;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [name, setName] = useState(trip.name);
  const [note, setNote] = useState(trip.note ?? "");
  const [newPersonName, setNewPersonName] = useState("");
  const [error, setError] = useState("");

  function netFor(id: number): number {
    return nets?.find((n) => n.participantId === id)?.netCents ?? 0;
  }

  async function toggleParticipant(id: number) {
    if (trip.participantIds.includes(id)) {
      const net = netFor(id);
      if (
        net !== 0 &&
        !confirm(
          `${participantLabel(id, options)} still has a balance on this trip. Remove them anyway?`,
        )
      ) {
        return;
      }
      await removeTripParticipant(trip.id!, id);
    } else {
      await addTripParticipant(trip.id!, id);
    }
  }

  async function addNewPerson() {
    const trimmed = newPersonName.trim();
    if (!trimmed) return;
    const id = await addPerson(trimmed);
    await addTripParticipant(trip.id!, id);
    setNewPersonName("");
  }

  async function save() {
    if (!name.trim()) {
      setError("Give the trip a name.");
      return;
    }
    await updateTrip(trip.id!, { name: name.trim(), note: note.trim() || undefined });
    onClose();
  }

  async function remove() {
    if (
      confirm(`Delete "${trip.name}" and everything in it? This can't be undone.`)
    ) {
      await deleteTrip(trip.id!);
      onClose();
      navigate("/trips");
    }
  }

  return (
    <Modal title="Edit trip" onClose={onClose}>
      <div className="field">
        <label htmlFor="edit-trip-name">Name</label>
        <input
          id="edit-trip-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="edit-trip-note">Note (optional)</label>
        <input
          id="edit-trip-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <div className="field">
        <label>Participants</label>
        <div className="chip-list">
          {options?.map((o) => (
            <button
              type="button"
              key={o.id}
              className={`chip ${trip.participantIds.includes(o.id) ? "active" : ""}`}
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
            + Add
          </button>
        </div>
      </div>
      {error && <p style={{ color: "var(--negative)" }}>{error}</p>}
      <button className="btn primary block" onClick={save}>
        Save changes
      </button>
      <button className="btn danger block" onClick={remove} style={{ marginTop: 10 }}>
        Delete trip
      </button>
    </Modal>
  );
}
