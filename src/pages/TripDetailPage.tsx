import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Header } from "../components/Header";
import { balanceTone, Hero, toneClass } from "../components/Hero";
import { Icon } from "../components/Icon";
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
  deleteTripSettlement,
  participantLabel,
  removeTripParticipant,
  setTripStatus,
  updateTrip,
  updateTripExpense,
  useParticipantOptions,
  useTrip,
  useTripExpenses,
  useTripParticipantNets,
  useTripSettlements,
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
import { equalSplit, splitItemizedReceipt } from "../lib/tripSplit";
import type { SuggestedSettlement } from "../lib/tripSplit";
import type { ExtractedReceipt } from "../lib/ocr";
import {
  ME_ID,
  type SplitMode,
  type Trip,
  type TripExpense,
  type TripExpenseItem,
  type TripExpenseSplit,
} from "../db/models";
import { smooth } from "../lib/smooth";
import { Arrow, FoldBody } from "../components/Fold";
import { Segmented } from "../components/Segmented";
import { feel } from "../lib/feel";
import { deleteAction, SwipeRow } from "../components/SwipeRow";

export function TripDetailPage() {
  const { id } = useParams();
  const tripId = id ? Number(id) : undefined;
  const trip = useTrip(tripId);
  const expenses = useTripExpenses(tripId);
  const nets = useTripParticipantNets(tripId);
  const suggested = useTripSuggestedSettlements(tripId);
  const options = useParticipantOptions();
  const settings = useSettings();
  const currency = trip?.currency ?? settings?.defaultCurrency ?? "USD";
  const [editing, setEditing] = useState(false);
  const [addingExpense, setAddingExpense] = useState(false);
  const [editingExpense, setEditingExpense] = useState<TripExpense | null>(null);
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
    <div className={toneClass(isParticipant ? balanceTone(myNet) : "ground")}>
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
        <Hero
          net={
            !isParticipant
              ? formatMoney(totalSpend, currency)
              : myNet === 0
                ? "All even"
                : formatMoney(Math.abs(myNet), currency)
          }
          sub={
            !isParticipant
              ? "spent in all. You're not in this one."
              : myNet === 0
                ? "You're settled up here"
                : myNet > 0
                  ? "owed to you here"
                  : "is what you owe here"
          }
        >
          {trip.status === "settled" && (
            <div className="hero-pills">
              <span>Settled</span>
            </div>
          )}
        </Hero>

        <div className="section-title">Participants</div>
        <div className="list" ref={smooth}>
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
            <div className="list" ref={smooth}>
              {suggested.map((s) => (
                <SuggestedSettlementRow
                  // Keyed by amount too, so the input resets to what's left
                  // after a partial settlement.
                  key={`${s.fromParticipantId}-${s.toParticipantId}-${s.amountCents}`}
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
          <div className="list" ref={smooth}>
            {expenses.map((e) => (
              <ExpenseRow
                key={e.id}
                expense={e}
                currency={currency}
                options={options}
                onEdit={() => setEditingExpense(e)}
              />
            ))}
          </div>
        ) : (
          <p className="muted" style={{ textAlign: "center" }}>
            No expenses logged yet.
          </p>
        )}

        <SettlementHistory tripId={tripId} currency={currency} options={options} />

        <button className="btn primary block" onClick={() => setAddingExpense(true)}>
          + Add expense
        </button>
        <button className="btn block" onClick={() => setRecording(true)}>
          Record a settlement
        </button>
        <button className="btn block" onClick={toggleStatus}>
          {trip.status === "active" ? "Mark group settled" : "Reopen group"}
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
      {editingExpense && (
        <AddExpenseModal
          tripId={tripId}
          participantIds={trip.participantIds}
          currency={currency}
          options={options}
          expense={editingExpense}
          onClose={() => setEditingExpense(null)}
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
  const amount = (
    <span className={`amount ${netCents === 0 ? "" : netCents > 0 ? "pos" : "neg"}`}>
      {netCents === 0 ? "Settled" : formatMoney(Math.abs(netCents), currency)}
    </span>
  );

  if (participantId === ME_ID) {
    return (
      <div className="row" style={{ cursor: "default" }}>
        <span className="avatar">{label[0]?.toUpperCase() ?? "?"}</span>
        <span className="grow">
          <span className="title">{label}</span>
        </span>
        {amount}
      </div>
    );
  }

  return (
    <Link className="row" to={`/person/${participantId}`}>
      <span className="avatar">{label[0]?.toUpperCase() ?? "?"}</span>
      <span className="grow">
        <span className="title">{label}</span>
      </span>
      {amount}
    </Link>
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
  const [amount, setAmount] = useState(() => (settlement.amountCents / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function record() {
    const cents = parseMoneyToCents(amount);
    if (!cents || cents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (cents > settlement.amountCents) {
      setError(`Can't exceed the suggested ${formatMoney(settlement.amountCents, currency)}.`);
      return;
    }
    setError("");
    setBusy(true);
    try {
      await addTripSettlement(
        tripId,
        settlement.fromParticipantId,
        settlement.toParticipantId,
        cents,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row" style={{ cursor: "default", flexWrap: "wrap" }}>
      <span className="grow">
        <span className="title">
          {participantLabel(settlement.fromParticipantId, options)} →{" "}
          {participantLabel(settlement.toParticipantId, options)}
        </span>
        <br />
        <span className="meta">
          suggested {formatMoney(settlement.amountCents, currency)}
        </span>
      </span>
      <input
        className="num"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        style={{ flex: "0 0 80px" }}
        aria-label="Amount to record"
      />
      <button className="btn ghost" onClick={record} disabled={busy}>
        {busy ? "…" : "Record"}
      </button>
      {error && (
        <p style={{ color: "var(--negative)", width: "100%", margin: "4px 0 0" }}>{error}</p>
      )}
    </div>
  );
}

function ExpenseRow({
  expense,
  currency,
  options,
  onEdit,
}: {
  expense: TripExpense;
  currency: string;
  options: ParticipantOption[] | undefined;
  onEdit: () => void;
}) {
  const receipt = useReceiptForTripExpense(expense.id);
  const [url, setUrl] = useState<string>();
  const [showItems, setShowItems] = useState(false);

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
  const hasItems = !!expense.items?.length;
  const taxTip =
    (expense.taxCents ?? 0) + (expense.tipCents ?? 0) - (expense.discountCents ?? 0);

  return (
    <div>
      <SwipeRow
        actions={[
          { label: "Edit", icon: "edit", onAction: onEdit },
          deleteAction(() => deleteTripExpense(expense.id!)),
        ]}
      >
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
          {hasItems && (
            <button
              className="btn ghost"
              aria-label="Toggle item breakdown"
              aria-expanded={showItems}
              onClick={() => setShowItems((s) => !s)}
            >
              <Arrow open={showItems} />
            </button>
          )}
          <button className="btn ghost" aria-label="Edit expense" onClick={onEdit}>
            <Icon name="edit" size={18} />
          </button>
          <button
            className="btn ghost danger"
            aria-label="Delete expense"
            data-feel="trash"
            onClick={() => expense.id && deleteTripExpense(expense.id)}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
      </SwipeRow>
      <FoldBody open={showItems}>
        <div className="card" style={{ marginTop: 6, padding: 12 }}>
          {(expense.items ?? []).map((item, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 8,
                padding: "4px 0",
                fontSize: "0.85rem",
              }}
            >
              <span className="muted">
                {item.description} ·{" "}
                {item.participantIds.map((id) => participantLabel(id, options)).join(", ")}
              </span>
              <span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                {formatMoney(item.amountCents, currency)}
              </span>
            </div>
          ))}
          {taxTip !== 0 && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "4px 0",
                marginTop: 4,
                borderTop: "1px solid var(--border)",
                fontSize: "0.85rem",
              }}
            >
              <span className="muted">
                {expense.discountCents ? "Tax + tip − discount" : "Tax + tip"}
              </span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>
                {formatMoney(taxTip, currency)}
              </span>
            </div>
          )}
        </div>
      </FoldBody>
    </div>
  );
}

function SettlementHistory({
  tripId,
  currency,
  options,
}: {
  tripId: number;
  currency: string;
  options: ParticipantOption[] | undefined;
}) {
  const settlements = useTripSettlements(tripId);
  if (!settlements || settlements.length === 0) return null;

  return (
    <>
      <div className="section-title">Settlement history</div>
      <div className="list" ref={smooth}>
        {settlements.map((s) => (
          <div className="row" key={s.id} style={{ cursor: "default" }}>
            <span className="grow">
              <span className="title">
                {participantLabel(s.fromParticipantId, options)} →{" "}
                {participantLabel(s.toParticipantId, options)}
              </span>
              <br />
              <span className="meta">
                {formatDate(s.date)}
                {s.note ? ` · ${s.note}` : ""}
              </span>
            </span>
            <span className="amount">{formatMoney(s.amountCents, currency)}</span>
            <button
              className="btn ghost danger"
              aria-label="Delete settlement"
              onClick={() =>
                s.id &&
                confirm("Delete this settlement? The debt it paid off will reopen.") &&
                deleteTripSettlement(s.id)
              }
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

interface ItemDraft {
  description: string;
  amount: string;
  participantIds: number[];
}

function AddExpenseModal({
  tripId,
  participantIds,
  currency,
  options,
  expense,
  onClose,
}: {
  tripId: number;
  participantIds: number[];
  currency: string;
  options: ParticipantOption[] | undefined;
  expense?: TripExpense;
  onClose: () => void;
}) {
  const isEdit = !!expense;
  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(
    expense && expense.splitMode !== "itemized" ? (expense.totalCents / 100).toFixed(2) : "",
  );
  const [date, setDate] = useState(toDateInputValue(expense?.date ?? Date.now()));
  const [paidBy, setPaidBy] = useState<number>(
    expense?.paidByParticipantId ?? (participantIds.includes(ME_ID) ? ME_ID : participantIds[0]),
  );
  const [splitAmong, setSplitAmong] = useState<number[]>(
    expense && expense.splitMode !== "itemized"
      ? expense.splits.map((s) => s.participantId)
      : participantIds,
  );
  const [splitMode, setSplitMode] = useState<SplitMode>(expense?.splitMode ?? "equal");
  const [customAmounts, setCustomAmounts] = useState<Record<number, string>>(() => {
    if (!expense || expense.splitMode !== "custom") return {};
    const next: Record<number, string> = {};
    for (const s of expense.splits) next[s.participantId] = (s.amountCents / 100).toFixed(2);
    return next;
  });
  const [items, setItems] = useState<ItemDraft[]>(
    expense?.items?.map((i) => ({
      description: i.description,
      amount: (i.amountCents / 100).toFixed(2),
      participantIds: i.participantIds,
    })) ?? [],
  );
  const [taxAmount, setTaxAmount] = useState(
    expense?.taxCents ? (expense.taxCents / 100).toFixed(2) : "",
  );
  const [tipAmount, setTipAmount] = useState(
    expense?.tipCents ? (expense.tipCents / 100).toFixed(2) : "",
  );
  const [discountAmount, setDiscountAmount] = useState(
    expense?.discountCents ? (expense.discountCents / 100).toFixed(2) : "",
  );
  const [receipt, setReceipt] = useState<CapturedReceipt | null>(null);
  const [error, setError] = useState("");

  const totalCents = parseMoneyToCents(amount) ?? 0;
  const participantOptions = options?.filter((o) => participantIds.includes(o.id));
  const itemizedTotalCents =
    items.reduce((s, it) => s + (parseMoneyToCents(it.amount) ?? 0), 0) +
    (parseMoneyToCents(taxAmount) ?? 0) +
    (parseMoneyToCents(tipAmount) ?? 0) -
    (parseMoneyToCents(discountAmount) ?? 0);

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

  /** Pre-fill the item list / tax / tip from OCR, without clobbering
   *  whatever the user has already typed in. */
  function seedItemsFromExtracted(extracted: ExtractedReceipt) {
    setItems((prev) =>
      prev.length === 0 && extracted.items?.length
        ? extracted.items.map((i) => ({
            description: i.description,
            amount: (i.amountCents / 100).toFixed(2),
            participantIds: [],
          }))
        : prev,
    );
    setTaxAmount((prev) =>
      !prev && extracted.taxCents ? (extracted.taxCents / 100).toFixed(2) : prev,
    );
    setTipAmount((prev) =>
      !prev && extracted.tipCents ? (extracted.tipCents / 100).toFixed(2) : prev,
    );
    setDiscountAmount((prev) =>
      !prev && extracted.discountCents ? (extracted.discountCents / 100).toFixed(2) : prev,
    );
  }

  function switchToItemized() {
    setSplitMode("itemized");
    if (receipt) seedItemsFromExtracted(receipt.extracted);
  }

  function addItem() {
    setItems((prev) => [...prev, { description: "", amount: "", participantIds: [] }]);
  }

  function removeItem(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  function updateItem(index: number, patch: Partial<ItemDraft>) {
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  }

  function toggleItemParticipant(index: number, participantId: number) {
    setItems((prev) =>
      prev.map((it, i) =>
        i !== index
          ? it
          : {
              ...it,
              participantIds: it.participantIds.includes(participantId)
                ? it.participantIds.filter((id) => id !== participantId)
                : [...it.participantIds, participantId],
            },
      ),
    );
  }

  function onReceipt(captured: CapturedReceipt) {
    setReceipt(captured);
    const { amountCents, merchant } = captured.extracted;
    if (amountCents && !amount) setAmount((amountCents / 100).toFixed(2));
    if (merchant && !description) setDescription(merchant);
    if (splitMode === "itemized") seedItemsFromExtracted(captured.extracted);
  }

  async function save() {
    if (!description.trim()) {
      setError("What was this expense for?");
      return;
    }

    let splits: TripExpenseSplit[];
    let finalTotalCents: number;
    let finalItems: TripExpenseItem[] | undefined;
    let taxCents: number | undefined;
    let tipCents: number | undefined;
    let discountCents: number | undefined;

    if (splitMode === "itemized") {
      if (items.length === 0) {
        setError("Add at least one item — scan a receipt or add one manually.");
        return;
      }
      const parsedItems: TripExpenseItem[] = items.map((it) => ({
        description: it.description.trim() || "Item",
        amountCents: parseMoneyToCents(it.amount) ?? 0,
        participantIds: it.participantIds,
      }));
      if (parsedItems.some((it) => it.amountCents <= 0)) {
        setError("Every item needs an amount greater than zero.");
        return;
      }
      if (parsedItems.some((it) => it.participantIds.length === 0)) {
        setError("Assign every item to at least one person.");
        return;
      }
      taxCents = parseMoneyToCents(taxAmount) ?? 0;
      tipCents = parseMoneyToCents(tipAmount) ?? 0;
      discountCents = parseMoneyToCents(discountAmount) ?? 0;
      if (itemizedTotalCents <= 0) {
        setError("The discount can't be more than the bill.");
        return;
      }
      finalItems = parsedItems;
      splits = splitItemizedReceipt(parsedItems, taxCents, tipCents, discountCents);
      finalTotalCents = itemizedTotalCents;
    } else {
      if (!totalCents || totalCents <= 0) {
        setError("Enter an amount greater than zero.");
        return;
      }
      if (splitAmong.length === 0) {
        setError("Split it among at least one person.");
        return;
      }
      finalTotalCents = totalCents;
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
    }

    const input = {
      tripId,
      description,
      totalCents: finalTotalCents,
      paidByParticipantId: paidBy,
      date: fromDateInputValue(date),
      splitMode,
      splits,
      items: finalItems,
      taxCents,
      tipCents,
      discountCents,
    };
    const expenseId = isEdit ? expense!.id! : await addTripExpense(input);
    if (isEdit) await updateTripExpense(expenseId, input);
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
    <Modal title={isEdit ? "Edit expense" : "Add expense"} onClose={onClose}>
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
      {splitMode !== "itemized" && (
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
      )}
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
      {splitMode !== "itemized" && (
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
      )}
      <div className="field">
        <label>How to split</label>
        <Segmented
          label="How to split"
          value={splitMode}
          options={[
            { value: "equal", label: "Equal" },
            { value: "custom", label: "Custom" },
            { value: "itemized", label: "Itemized" },
          ]}
          onChange={(mode) =>
            mode === "equal"
              ? setSplitMode("equal")
              : mode === "custom"
                ? useCustomSplit()
                : switchToItemized()
          }
        />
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
      {splitMode === "itemized" && (
        <div className="field">
          <label>Items</label>
          {items.length === 0 && (
            <p className="muted" style={{ margin: "0 0 8px" }}>
              No items yet — scan a receipt below, or add one manually.
            </p>
          )}
          {items.map((item, i) => (
            <div
              key={i}
              style={{
                marginBottom: 10,
                paddingBottom: 10,
                borderBottom: "1px solid var(--border)",
              }}
            >
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <input
                  value={item.description}
                  onChange={(e) => updateItem(i, { description: e.target.value })}
                  placeholder="Item"
                  style={{ flex: 1 }}
                />
                <input
                  className="num"
                  inputMode="decimal"
                  value={item.amount}
                  onChange={(e) => updateItem(i, { amount: e.target.value })}
                  placeholder="0.00"
                  style={{ flex: "0 0 80px" }}
                />
                <button
                  type="button"
                  className="btn ghost danger"
                  aria-label="Remove item"
                  onClick={() => removeItem(i)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="chip-list">
                {participantOptions?.map((o) => (
                  <button
                    type="button"
                    key={o.id}
                    className={`chip ${item.participantIds.includes(o.id) ? "active" : ""}`}
                    onClick={() => toggleItemParticipant(i, o.id)}
                  >
                    {o.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button type="button" className="btn" onClick={addItem}>
            + Add item
          </button>
          <div className="field-row" style={{ marginTop: 14 }}>
            <div className="field">
              <label htmlFor="exp-tax">Tax</label>
              <input
                id="exp-tax"
                className="num"
                inputMode="decimal"
                value={taxAmount}
                onChange={(e) => setTaxAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="field">
              <label htmlFor="exp-tip">Tip</label>
              <input
                id="exp-tip"
                className="num"
                inputMode="decimal"
                value={tipAmount}
                onChange={(e) => setTipAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="field">
              <label htmlFor="exp-discount">Discount</label>
              <input
                id="exp-discount"
                className="num"
                inputMode="decimal"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>
          </div>
          <p className="muted" style={{ marginTop: -6 }}>
            Total: {formatMoney(itemizedTotalCents, currency)}
            {receipt?.extracted.amountCents !== undefined &&
              receipt.extracted.amountCents !== itemizedTotalCents && (
                <>
                  {" "}
                  · receipt scan found{" "}
                  {formatMoney(receipt.extracted.amountCents, currency)} — double check
                  you didn't miss an item.
                </>
              )}
          </p>
        </div>
      )}
      <ReceiptCapture onCapture={onReceipt} />
      {error && <p style={{ color: "var(--negative)" }}>{error}</p>}
      <button className="btn primary block" onClick={save} style={{ marginTop: 12 }}>
        {isEdit ? "Save changes" : "Save expense"}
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
  options,
  onClose,
}: {
  trip: Trip;
  options: ParticipantOption[] | undefined;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [name, setName] = useState(trip.name);
  const [note, setNote] = useState(trip.note ?? "");
  const [newPersonName, setNewPersonName] = useState("");
  const [error, setError] = useState("");

  async function toggleParticipant(id: number) {
    setError("");
    if (!trip.participantIds.includes(id)) {
      await addTripParticipant(trip.id!, id);
      return;
    }
    try {
      await removeTripParticipant(trip.id!, id);
    } catch (err) {
      setError(
        `${participantLabel(id, options)} can't be removed yet. ${err instanceof Error ? err.message : ""}`,
      );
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
      setError("Give the group a name.");
      return;
    }
    await updateTrip(trip.id!, { name: name.trim(), note: note.trim() || undefined });
    onClose();
  }

  async function remove() {
    if (
      confirm(`Delete "${trip.name}" and everything in it? This can't be undone.`)
    ) {
      feel("trash");
      await deleteTrip(trip.id!);
      onClose();
      navigate("/groups");
    }
  }

  return (
    <Modal title="Edit group" onClose={onClose}>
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
        Delete group
      </button>
    </Modal>
  );
}
