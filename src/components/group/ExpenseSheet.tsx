import { useState } from "react";
import {
  ME_ID,
  type SplitMode,
  type Trip,
  type TripExpense,
  type TripExpenseItem,
  type TripExpenseSplit,
} from "../../db/models";
import { addReceipt } from "../../features/receipts/api";
import {
  addTripExpense,
  participantLabel,
  updateTripExpense,
  type ParticipantOption,
} from "../../features/trips/api";
import { expenseIcon, type ExpenseKind } from "../../lib/expenseKind";
import {
  formatMoney,
  fromDateInputValue,
  parseMoneyToCents,
  toDateInputValue,
} from "../../lib/format";
import type { ExtractedReceipt } from "../../lib/ocr";
import { memberFor } from "../../lib/room";
import { equalSplit, splitItemizedReceipt } from "../../lib/tripSplit";
import { Icon } from "../Icon";
import { Modal } from "../Modal";
import { ReceiptCapture, type CapturedReceipt } from "../ReceiptCapture";
import { Segmented } from "../Segmented";

interface ItemDraft {
  description: string;
  amount: string;
  participantIds: number[];
}

/** Adding something to a group, or changing it. */
export function ExpenseSheet({
  trip,
  options,
  expense,
  kind,
  onClose,
}: {
  trip: Trip;
  options: ParticipantOption[] | undefined;
  expense?: TripExpense;
  /** The button that opened it. Its name will do if nobody types one. */
  kind?: ExpenseKind;
  onClose: () => void;
}) {
  const { currency } = trip;
  const isEdit = !!expense;
  // Whoever has left doesn't get new things, but keeps their part of old ones.
  const [participantIds] = useState(() => {
    const involved = new Set([
      expense?.paidByParticipantId,
      ...(expense?.splits.map((s) => s.participantId) ?? []),
    ]);
    return trip.participantIds.filter((id) => involved.has(id) || !memberFor(trip, id)?.left);
  });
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
  const [busy, setBusy] = useState(false);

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
    const what = description.trim() || kind?.label;
    if (!what) {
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
        setError("Add at least one item first. Scan a receipt or type one in.");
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
      tripId: trip.id!,
      description: what,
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
    setBusy(true);
    try {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't save. Try again.");
      setBusy(false);
    }
  }

  return (
    <Modal title={isEdit ? "Edit expense" : (kind?.label ?? "Add something")} onClose={onClose}>
      <div className="field">
        <label htmlFor="exp-desc">What was it for?</label>
        <div className="with-icon-field">
          <Icon name={expenseIcon(description || kind?.label || "")} size={22} />
          <input
            id="exp-desc"
            autoFocus={!kind && !isEdit}
            value={description}
            maxLength={120}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={`e.g. ${kind?.hint ?? "Uber to the airport"}`}
          />
        </div>
      </div>
      {splitMode !== "itemized" && (
        <div className="field">
          <label htmlFor="exp-amount">Total amount</label>
          <input
            id="exp-amount"
            className="num"
            inputMode="decimal"
            autoFocus={!!kind}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
          />
        </div>
      )}
      <div className="field">
        <label>Paid by</label>
        <div className="chip-list">
          {participantOptions?.map((o) => (
            <button
              type="button"
              key={o.id}
              className={`chip ${paidBy === o.id ? "active" : ""}`}
              aria-pressed={paidBy === o.id}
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
                aria-pressed={splitAmong.includes(o.id)}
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
              No items yet. Scan a receipt below, or type one in.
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
                    aria-pressed={item.participantIds.includes(o.id)}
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
                  {formatMoney(receipt.extracted.amountCents, currency)}. Check that no
                  item is missing.
                </>
              )}
          </p>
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
      <ReceiptCapture onCapture={onReceipt} />
      {trip.room && receipt && (
        <p className="hint" style={{ marginTop: 8 }}>
          The photo stays on your phone. The others see the items and the amounts.
        </p>
      )}
      {error && (
        <p className="error" role="alert" style={{ marginTop: 12 }}>
          {error}
        </p>
      )}
      <button
        className="btn primary block"
        onClick={save}
        disabled={busy}
        style={{ marginTop: 12 }}
      >
        {isEdit ? "Save changes" : "Add it"}
      </button>
    </Modal>
  );
}
