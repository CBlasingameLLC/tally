import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Header } from "../components/Header";
import { Hero, toneClass } from "../components/Hero";
import { Icon } from "../components/Icon";
import { Modal } from "../components/Modal";
import { DisclaimerNote } from "../components/Disclaimer";
import {
  deleteDebt,
  closeDebt,
  updateDebt,
  useDebt,
} from "../features/debts/api";
import { db } from "../db/db";
import type { Debt, DebtDirection, InterestType, Payment } from "../db/models";
import { AgreementCard } from "../components/AgreementCard";
import { PaymentSheet } from "../components/TellSheets";
import { NudgeSheet } from "../components/NudgeSheet";
import { PaySheet } from "../components/PaySheet";
import { isConnected } from "../features/mail";
import { addSharedPayment } from "../features/payments/shared";
import { usePerson } from "../features/people/api";
import {
  addPayment,
  deletePayment,
  usePaymentsForDebt,
} from "../features/payments/api";
import { useReceiptForDebt, receiptObjectUrl } from "../features/receipts/api";
import {
  addReminder,
  completeReminder,
  deleteReminder,
  useRemindersForDebt,
} from "../features/reminders/api";
import { useSettings } from "../features/settings";
import { CURRENCIES } from "../lib/currency";
import {
  confirmedPayments,
  debtInterestCents,
  debtOutstandingCents,
  paymentsTotalCents,
} from "../lib/debtMath";
import { amortizationSchedule } from "../lib/finance";
import {
  describeDue,
  normalizeRecurrence,
  recurrenceLabel,
  reminderStatus,
  type Recurrence,
} from "../lib/reminders";
import {
  formatMoney,
  formatDate,
  formatPercent,
  parseMoneyToCents,
  parseRatePercent,
  toDateInputValue,
  fromDateInputValue,
} from "../lib/format";
import { smooth } from "../lib/smooth";
import { Segmented } from "../components/Segmented";
import { feel, motionOk } from "../lib/feel";
import { deleteAction, SwipeRow } from "../components/SwipeRow";

export function DebtPage() {
  const { id } = useParams();
  const debtId = id ? Number(id) : undefined;
  const debt = useDebt(debtId);
  const payments = usePaymentsForDebt(debtId);
  const settings = useSettings();
  const currency = debt?.currency ?? settings?.defaultCurrency ?? "USD";
  const navigate = useNavigate();
  const [addingPayment, setAddingPayment] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [nudging, setNudging] = useState(false);
  const [telling, setTelling] = useState<Payment | null>(null);
  const person = usePerson(debt?.personId);

  if (debtId === undefined) return null;
  if (!debt || !payments || !person) return null;

  // Both freeze at the moment the debt was closed (see debtAsOf).
  const accrued = debtInterestCents(debt, payments);
  const outstanding = debtOutstandingCents(debt, payments);
  const paidTotal = paymentsTotalCents(payments);
  const forgiven = debt.status === "forgiven";
  const closed = debt.status !== "open";
  const firstName = person.name.split(/\s+/)[0];
  const iOwe = debt.direction === "iOwe";
  const dirLabel = iOwe ? `You owe ${firstName}` : `${firstName} owes you`;
  const counted = confirmedPayments(payments);
  // Terms agreed later can differ from what the receipt added up to.
  const haggled =
    debt.principalCents - (debt.items ?? []).reduce((sum, i) => sum + i.amountCents, 0);

  async function remove() {
    if (confirm("Delete this debt and its payments? This can't be undone.")) {
      feel("trash");
      await deleteDebt(debtId!);
      navigate(-1);
    }
  }

  /** Save a payment; on an agreed debt, follow up by telling the other person. */
  async function recordPayment(amountCents: number, date: number, note?: string) {
    feel("paid");
    if (!debt!.uid) {
      await addPayment(debtId!, amountCents, date, note);
      return;
    }
    const id = await addSharedPayment(debt!, amountCents, date, note);
    if (!isConnected(person!)) setTelling((await db.payments.get(id)) ?? null);
  }

  async function toggleSettled() {
    await closeDebt(debtId!, debt!.status === "open" ? "settled" : "open");
  }

  return (
    <div className={toneClass(closed ? "ground" : iOwe ? "them" : "me")}>
      <Header
        title={debt.description || "Debt"}
        back
        right={
          <button
            type="button"
            className="btn ghost"
            onClick={() => setEditing(true)}
          >
            Edit
          </button>
        }
      />
      <main className="app-main">
        <Hero
          net={formatMoney(outstanding, currency)}
          struck={closed && outstanding !== 0}
          sub={`${dirLabel} · since ${formatDate(debt.openedAt)}`}
        >
          {closed && (
            <div className="hero-pills">
              <span>
                {forgiven ? "Forgiven" : "Settled"}
                {forgiven && debt.forgivenAt ? ` ${formatDate(debt.forgivenAt)}` : ""}
                {!forgiven && debt.settledAt ? ` ${formatDate(debt.settledAt)}` : ""}
              </span>
            </div>
          )}
        </Hero>

        {!closed && outstanding > 0 && (
          <button
            className="btn primary big block"
            onClick={() => (iOwe ? setPaying(true) : setNudging(true))}
          >
            {iOwe ? `Pay ${firstName}` : `Nudge ${firstName}`}
          </button>
        )}

        <AgreementCard debt={debt} payments={payments} person={person} />

        <section className="card">
          <div className="section-title">Breakdown</div>
          {debt.items?.map((item, i) => (
            <BreakdownRow
              key={i}
              label={item.description}
              value={formatMoney(item.amountCents, currency)}
            />
          ))}
          {debt.items && haggled !== 0 && (
            <BreakdownRow
              label={haggled < 0 ? "Haggled off" : "Haggled on"}
              value={`${haggled < 0 ? "−" : "+"} ${formatMoney(Math.abs(haggled), currency)}`}
            />
          )}
          <BreakdownRow label={debt.items ? "Total share" : "Principal"} value={formatMoney(debt.principalCents, currency)} />
          {debt.interestType !== "none" && (
            <BreakdownRow
              label={`Interest (${debt.interestType}, ${formatPercent(debt.interestRate ?? 0)}/yr)`}
              value={formatMoney(accrued, currency)}
            />
          )}
          <BreakdownRow label="Paid" value={`− ${formatMoney(paidTotal, currency)}`} />
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              paddingTop: 10,
              marginTop: 6,
              borderTop: "1px solid var(--border)",
              fontWeight: 700,
            }}
          >
            <span>Outstanding</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>
              {formatMoney(outstanding, currency)}
            </span>
          </div>
          {debt.interestType !== "none" && !closed && outstanding > 0 && (
            <div style={{ marginTop: 14 }}>
              <button className="btn block" onClick={() => setShowPlan(true)}>
                Build a payment plan
              </button>
            </div>
          )}
        </section>

        <ReceiptView debtId={debtId} />

        <RemindersCard debtId={debtId} />

        <div className="section-title">Payments</div>
        {counted.length > 0 ? (
          <div className="list" ref={smooth}>
            {counted.map((p) => (
              <SwipeRow key={p.id} actions={[deleteAction(() => deletePayment(p.id!))]}>
                <div className="row">
                  <span className="grow">
                    <span className="title">{formatMoney(p.amountCents, currency)}</span>
                    <br />
                    <span className="meta">
                      {formatDate(p.date)}
                      {p.note ? ` · ${p.note}` : ""}
                    </span>
                  </span>
                  <button
                    className="btn ghost danger"
                    aria-label="Delete payment"
                    data-feel="trash"
                    onClick={() => p.id && deletePayment(p.id)}
                  >
                    <Icon name="close" size={18} />
                  </button>
                </div>
              </SwipeRow>
            ))}
          </div>
        ) : (
          <p className="muted" style={{ textAlign: "center" }}>
            No payments recorded yet.
          </p>
        )}

        {!closed && (
          <button
            className="btn block"
            onClick={() => setAddingPayment(true)}
          >
            + Record a payment
          </button>
        )}

        {debt.direction === "owedToMe" && debt.status === "open" && outstanding > 0 && (
          <ForgiveAction debtId={debtId} />
        )}

        <button className="btn block" onClick={toggleSettled}>
          {debt.status === "open" ? "Mark as settled" : "Reopen debt"}
        </button>
        <button className="btn danger block" onClick={remove}>
          Delete debt
        </button>
      </main>

      {addingPayment && (
        <AddPaymentModal
          outstandingCents={outstanding}
          currency={currency}
          onSave={recordPayment}
          onClose={() => setAddingPayment(false)}
        />
      )}
      {paying && (
        <PaySheet
          person={person}
          outstandingCents={outstanding}
          currency={currency}
          description={debt.description}
          needsConfirmation={debt.uid !== undefined}
          onPaid={async (amountCents, note) => {
            await recordPayment(amountCents, Date.now(), note);
            setPaying(false);
          }}
          onClose={() => setPaying(false)}
        />
      )}
      {nudging && (
        <NudgeSheet
          person={person}
          amountCents={outstanding}
          currency={currency}
          description={debt.description}
          debtUid={debt.uid}
          onClose={() => setNudging(false)}
        />
      )}
      {telling && (
        <PaymentSheet
          debt={debt}
          payment={telling}
          person={person}
          onClose={() => setTelling(null)}
        />
      )}
      {showPlan && (
        <PaymentPlanModal
          principalCents={outstanding}
          annualRate={debt.interestRate ?? 0}
          currency={currency}
          onClose={() => setShowPlan(false)}
        />
      )}
      {editing && (
        <EditDebtModal debt={debt} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

function EditDebtModal({ debt, onClose }: { debt: Debt; onClose: () => void }) {
  const [direction, setDirection] = useState<DebtDirection>(debt.direction);
  const [amount, setAmount] = useState((debt.principalCents / 100).toFixed(2));
  const [currency, setCurrency] = useState(debt.currency);
  const [openedOn, setOpenedOn] = useState(toDateInputValue(debt.openedAt));
  const [description, setDescription] = useState(debt.description ?? "");
  const [interestType, setInterestType] = useState<InterestType>(
    debt.interestType,
  );
  const [ratePercent, setRatePercent] = useState(
    debt.interestRate ? formatPercent(debt.interestRate).replace("%", "") : "",
  );
  const [periods, setPeriods] = useState(
    String(debt.compoundPeriodsPerYear ?? 12),
  );
  const [error, setError] = useState("");

  async function save() {
    const principalCents = parseMoneyToCents(amount);
    if (!principalCents || principalCents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    if (!openedOn || fromDateInputValue(openedOn) > Date.now()) {
      setError("Pick the day it started — today or earlier.");
      return;
    }
    let interestRate: number | undefined;
    if (interestType !== "none") {
      const parsed = parseRatePercent(ratePercent);
      if ("error" in parsed) {
        setError(parsed.error);
        return;
      }
      interestRate = parsed.rate;
    }
    await updateDebt(debt.id!, {
      direction,
      principalCents,
      currency,
      // Untouched dates keep their original time of day.
      openedAt:
        openedOn === toDateInputValue(debt.openedAt)
          ? debt.openedAt
          : fromDateInputValue(openedOn),
      description: description.trim() || undefined,
      interestType,
      interestRate,
      compoundPeriodsPerYear:
        interestType === "compound" ? Number(periods) || 12 : undefined,
    });
    onClose();
  }

  return (
    <Modal title="Edit debt" onClose={onClose}>
      {debt.uid && (
        <p className="hint" style={{ marginBottom: 14 }}>
          You two agreed to this. Changes here only affect your copy.
        </p>
      )}
      <div className="field">
        <label>Direction</label>
        <Segmented
          label="Who owes who"
          value={direction}
          options={[
            { value: "owedToMe", label: "They owe me" },
            { value: "iOwe", label: "I owe them" },
          ]}
          onChange={setDirection}
        />
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="edit-amount">Amount</label>
          <input
            id="edit-amount"
            className="num"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="field" style={{ flex: "0 0 90px" }}>
          <label htmlFor="edit-currency">Currency</label>
          <select
            id="edit-currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="edit-opened">Started on</label>
        <input
          id="edit-opened"
          type="date"
          max={toDateInputValue(Date.now())}
          value={openedOn}
          onChange={(e) => setOpenedOn(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="edit-desc">Description (optional)</label>
        <input
          id="edit-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="field">
        <label>Interest</label>
        <Segmented
          label="Interest"
          value={interestType}
          options={[
            { value: "none", label: "None" },
            { value: "simple", label: "Simple" },
            { value: "compound", label: "Compound" },
          ]}
          onChange={setInterestType}
        />
      </div>
      {interestType !== "none" && (
        <div className="field-row">
          <div className="field">
            <label htmlFor="edit-rate">Annual rate (%)</label>
            <input
              id="edit-rate"
              className="num"
              inputMode="decimal"
              value={ratePercent}
              onChange={(e) => setRatePercent(e.target.value)}
            />
          </div>
          {interestType === "compound" && (
            <div className="field">
              <label htmlFor="edit-periods">Compounds/yr</label>
              <input
                id="edit-periods"
                className="num"
                inputMode="numeric"
                value={periods}
                onChange={(e) => setPeriods(e.target.value)}
              />
            </div>
          )}
        </div>
      )}
      {error && <p style={{ color: "var(--negative)" }}>{error}</p>}
      <button type="button" className="btn primary block" onClick={save}>
        Save changes
      </button>
    </Modal>
  );
}

function ReceiptView({ debtId }: { debtId: number }) {
  const receipt = useReceiptForDebt(debtId);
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

  if (!receipt || !url) return null;

  return (
    <section className="card">
      <div className="section-title">Receipt</div>
      <img
        src={url}
        alt="Receipt"
        data-testid="debt-receipt"
        style={{
          width: "100%",
          maxHeight: 320,
          objectFit: "contain",
          borderRadius: 10,
          border: "1px solid var(--border)",
        }}
      />
    </section>
  );
}

function RemindersCard({ debtId }: { debtId: number }) {
  const reminders = useRemindersForDebt(debtId);
  const [adding, setAdding] = useState(false);

  return (
    <section className="card">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div className="section-title" style={{ margin: 0 }}>
          Reminders
        </div>
        <button className="btn ghost" onClick={() => setAdding(true)}>
          + Add
        </button>
      </div>

      {reminders && reminders.length > 0 ? (
        <div className="list" ref={smooth} style={{ marginTop: 10 }}>
          {reminders.map((r) => {
            const status = reminderStatus(r.dueDate);
            const recurrence = normalizeRecurrence(r.recurrence);
            return (
              <SwipeRow
                key={r.id}
                actions={[
                  {
                    label: recurrence === "none" ? "Done" : "Next",
                    icon: "check",
                    tone: "go",
                    onAction: () => completeReminder(r.id!),
                  },
                  deleteAction(() => deleteReminder(r.id!)),
                ]}
              >
                <div className="row">
                  <span className="grow">
                    <span
                      className="title"
                      style={
                        status === "overdue"
                          ? { color: "var(--negative)" }
                          : undefined
                      }
                    >
                      {describeDue(r.dueDate)}
                    </span>
                    <br />
                    <span className="meta">
                      {formatDate(r.dueDate)}
                      {recurrence !== "none"
                        ? ` · ${recurrenceLabel(recurrence).toLowerCase()}`
                        : ""}
                    </span>
                  </span>
                  <button
                    className="btn ghost"
                    aria-label="Mark reminder done"
                    title={recurrence === "none" ? "Dismiss" : "Advance to next"}
                    onClick={() => r.id && completeReminder(r.id)}
                  >
                    <Icon name="check" size={18} />
                  </button>
                  <button
                    className="btn ghost danger"
                    aria-label="Delete reminder"
                    data-feel="trash"
                    onClick={() => r.id && deleteReminder(r.id)}
                  >
                    <Icon name="close" size={18} />
                  </button>
                </div>
              </SwipeRow>
            );
          })}
        </div>
      ) : (
        <p className="muted" style={{ margin: "8px 0 0" }}>
          No reminders. Add one to get a nudge when a payment is due.
        </p>
      )}

      {adding && (
        <AddReminderModal debtId={debtId} onClose={() => setAdding(false)} />
      )}
    </section>
  );
}

function AddReminderModal({
  debtId,
  onClose,
}: {
  debtId: number;
  onClose: () => void;
}) {
  const inAWeek = Date.now() + 7 * 86_400_000;
  const [date, setDate] = useState(toDateInputValue(inAWeek));
  const [recurrence, setRecurrence] = useState<Recurrence>("none");

  async function save() {
    if (!date) return;
    await addReminder(debtId, fromDateInputValue(date), recurrence);
    onClose();
  }

  return (
    <Modal title="Set a reminder" onClose={onClose}>
      <div className="field">
        <label htmlFor="reminder-date">Remind me on</label>
        <input
          id="reminder-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="field">
        <label>Repeat</label>
        <Segmented
          label="Repeat"
          value={recurrence}
          options={[
            { value: "none", label: "Once" },
            { value: "weekly", label: "Weekly" },
            { value: "monthly", label: "Monthly" },
          ]}
          onChange={setRecurrence}
        />
      </div>
      <p className="muted" style={{ fontSize: "0.8rem" }}>
        Reminders show up in the app. Turn on notifications in Settings to also
        get a heads-up on this device.
      </p>
      <button className="btn primary block" onClick={save}>
        Save reminder
      </button>
    </Modal>
  );
}

/**
 * Forgives a debt with a short chain-break animation. `prefers-reduced-motion`
 * skips straight to forgiving — no animation to wait for in that case. A
 * `firedRef` guard means the debt gets forgiven exactly once even though
 * `onAnimationEnd` bubbles from more than one animated child.
 */
function ForgiveAction({ debtId }: { debtId: number }) {
  const [animating, setAnimating] = useState(false);
  const firedRef = useRef(false);

  function start() {
    if (!motionOk()) {
      closeDebt(debtId, "forgiven");
      return;
    }
    firedRef.current = false;
    setAnimating(true);
  }

  function onAnimationEnd() {
    if (firedRef.current) return;
    firedRef.current = true;
    closeDebt(debtId, "forgiven");
  }

  if (animating) {
    return (
      <div className="chain-break" onAnimationEnd={onAnimationEnd} aria-hidden="true">
        <svg viewBox="0 0 100 40" width="100" height="40">
          <ellipse
            className="chain-link chain-link-a"
            cx="35"
            cy="20"
            rx="16"
            ry="11"
            fill="none"
            stroke="var(--muted)"
            strokeWidth="6"
          />
          <ellipse
            className="chain-link chain-link-b"
            cx="65"
            cy="20"
            rx="16"
            ry="11"
            fill="none"
            stroke="var(--muted)"
            strokeWidth="6"
          />
          <circle className="chain-shard chain-shard-1" cx="50" cy="20" r="2.5" fill="var(--accent)" />
          <circle className="chain-shard chain-shard-2" cx="50" cy="20" r="2.5" fill="var(--accent)" />
          <circle className="chain-shard chain-shard-3" cx="50" cy="20" r="2.5" fill="var(--accent)" />
        </svg>
      </div>
    );
  }

  return (
    <button className="btn block" data-feel="trash" onClick={start}>
      Forgive debt
    </button>
  );
}

function BreakdownRow({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        padding: "6px 0",
      }}
    >
      <span className="muted">{label}</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
}

function AddPaymentModal({
  outstandingCents,
  currency,
  onSave,
  onClose,
}: {
  outstandingCents: number;
  currency: string;
  onSave: (amountCents: number, date: number, note?: string) => Promise<void>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(toDateInputValue(Date.now()));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function save() {
    const cents = parseMoneyToCents(amount);
    if (!cents || cents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    await onSave(cents, fromDateInputValue(date), note);
    onClose();
  }

  return (
    <Modal title="Record a payment" onClose={onClose}>
      <div className="field">
        <label htmlFor="pay-amount">Amount</label>
        <input
          id="pay-amount"
          className="num"
          inputMode="decimal"
          autoFocus
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
        />
        {outstandingCents > 0 && (
          <button
            className="btn ghost"
            style={{ alignSelf: "flex-start" }}
            onClick={() => setAmount((outstandingCents / 100).toFixed(2))}
          >
            Pay full balance ({formatMoney(outstandingCents, currency)})
          </button>
        )}
      </div>
      <div className="field">
        <label htmlFor="pay-date">Date</label>
        <input
          id="pay-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="pay-note">Note (optional)</label>
        <input
          id="pay-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Venmo"
        />
      </div>
      {error && <p style={{ color: "var(--negative)" }}>{error}</p>}
      <button className="btn primary block" onClick={save}>
        Save payment
      </button>
    </Modal>
  );
}

function PaymentPlanModal({
  principalCents,
  annualRate,
  currency,
  onClose,
}: {
  principalCents: number;
  annualRate: number;
  currency: string;
  onClose: () => void;
}) {
  const [count, setCount] = useState("4");
  const n = Math.max(1, Number(count) || 1);
  const schedule = useMemo(
    () => amortizationSchedule(principalCents, annualRate, n),
    [principalCents, annualRate, n],
  );
  const totalPaid = schedule.reduce((s, i) => s + i.paymentCents, 0);

  return (
    <Modal title="Payment plan" onClose={onClose}>
      <div className="field">
        <label htmlFor="count">Number of monthly payments</label>
        <input
          id="count"
          className="num"
          inputMode="numeric"
          value={count}
          onChange={(e) => setCount(e.target.value)}
        />
      </div>
      <p className="muted">
        {formatMoney(principalCents, currency)} at {formatPercent(annualRate)}/yr
        over {n} month{n === 1 ? "" : "s"} · total{" "}
        {formatMoney(totalPaid, currency)}
      </p>
      <div className="list" ref={smooth} style={{ marginTop: 10 }}>
        {schedule.map((inst) => (
          <div className="row" key={inst.index}>
            <span className="grow">
              <span className="title">Payment {inst.index}</span>
              <br />
              <span className="meta">
                {formatMoney(inst.principalCents, currency)} principal ·{" "}
                {formatMoney(inst.interestCents, currency)} interest
              </span>
            </span>
            <span className="amount">
              {formatMoney(inst.paymentCents, currency)}
            </span>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 14 }}>
        <DisclaimerNote />
      </div>
    </Modal>
  );
}
