import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Fold from "../components/Fold";
import { AddFavorModal, FavorsCard } from "../components/FavorsCard";
import { Header } from "../components/Header";
import { balanceTone, Hero, toneClass } from "../components/Hero";
import { Icon, type IconName } from "../components/Icon";
import { AddRepeatModal, RepeatsCard } from "../components/RepeatsCard";
import { Modal } from "../components/Modal";
import { DisclaimerNote } from "../components/Disclaimer";
import {
  HandlesFields,
  parseHandlesDraft,
  toHandlesDraft,
} from "../components/HandlesFields";
import { ConnectCard, ConnectedPill } from "../components/Connect";
import { MailSection } from "../components/MailCard";
import { NudgeSheet } from "../components/NudgeSheet";
import { BalanceChart } from "../components/BalanceChart";
import { StatGrid } from "../components/StatGrid";
import { deletePerson, updatePerson, usePerson } from "../features/people/api";
import { addDebt, closeDebt, deleteDebt, useDebtsForPerson } from "../features/debts/api";
import { usePaymentsForDebt } from "../features/payments/api";
import { proposeDebt } from "../features/deals/api";
import { isConnected } from "../features/mail";
import { addReceipt } from "../features/receipts/api";
import { db } from "../db/db";
import { firstName as firstNameOf } from "../lib/who";
import { debtOutstandingCents } from "../lib/debtMath";
import { ReceiptCapture, type CapturedReceipt } from "../components/ReceiptCapture";
import {
  usePersonBalanceBreakdown,
  usePersonNetCents,
  type TripContribution,
} from "../features/balances";
import {
  participantLabel,
  useParticipantOptions,
  useTripActivityForParticipant,
} from "../features/trips/api";
import { usePersonStats } from "../features/stats";
import { useSettings } from "../features/settings";
import { useUnlock } from "../features/unlock";
import { CURRENCIES } from "../lib/currency";
import { estimateInBase } from "../lib/currency";
import {
  formatDate,
  formatMoney,
  fromDateInputValue,
  parseMoneyToCents,
  parseRatePercent,
  toDateInputValue,
} from "../lib/format";
import type { Debt, DebtDirection, InterestType, Person } from "../db/models";
import { smooth } from "../lib/smooth";
import { Segmented } from "../components/Segmented";
import { feel } from "../lib/feel";
import { SwipeRow, type SwipeAction } from "../components/SwipeRow";
import { Switch } from "../components/Switch";

function DebtRow({ debt }: { debt: Debt }) {
  const payments = usePaymentsForDebt(debt.id) ?? [];
  const forgiven = debt.status === "forgiven";
  const outstanding = debtOutstandingCents(debt, payments);
  const settled = debt.status === "settled";
  const open = debt.status === "open";
  const actions: SwipeAction[] = [
    {
      label: open ? "Settle" : "Reopen",
      icon: open ? "check" : "repeat",
      tone: "go",
      onAction: () => {
        if (open) feel("paid");
        void closeDebt(debt.id!, open ? "settled" : "open");
      },
    },
    {
      label: "Delete",
      icon: "trash",
      tone: "danger",
      onAction: () => {
        if (!confirm("Delete this debt and its payments? This can't be undone.")) return;
        feel("trash");
        void deleteDebt(debt.id!);
      },
    },
  ];
  return (
    <SwipeRow actions={actions}>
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
            {forgiven && " · forgiven"}
          </span>
        </span>
        <span
          className={`amount ${settled || forgiven ? "" : debt.direction === "owedToMe" ? "pos" : "neg"}`}
          style={forgiven ? { textDecoration: "line-through" } : undefined}
        >
          {formatMoney(outstanding, debt.currency)}
        </span>
      </Link>
    </SwipeRow>
  );
}

function TripBreakdownRow({
  personId,
  contribution,
}: {
  personId: number;
  contribution: TripContribution;
}) {
  const [opened, setOpened] = useState(false);
  const options = useParticipantOptions();
  const activity = useTripActivityForParticipant(
    opened ? contribution.tripId : undefined,
    personId,
  );

  return (
    <div style={{ padding: "6px 0" }}>
      <Fold
        onOpen={() => setOpened(true)}
        label={<span className="muted">{contribution.tripName}</span>}
        aside={
          <span style={{ fontVariantNumeric: "tabular-nums" }}>
            {formatMoney(Math.abs(contribution.netCents), contribution.currency)}
          </span>
        }
      >
        <div style={{ paddingTop: 6, paddingLeft: 4 }}>
          {!activity || (activity.expenses.length === 0 && activity.settlements.length === 0) ? (
            <p className="muted" style={{ fontSize: "0.8rem" }}>
              {activity ? "No activity yet." : "Loading…"}
            </p>
          ) : (
            <>
              {activity.expenses.map((e) => {
                const share = e.splits.find((s) => s.participantId === personId)?.amountCents ?? 0;
                const paidByThem = e.paidByParticipantId === personId;
                return (
                  <div
                    key={`e${e.id}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.85rem",
                      padding: "3px 0",
                    }}
                  >
                    <span className="muted">
                      {formatDate(e.date)} · {e.description || "Expense"}
                      {paidByThem ? " (paid)" : " (share)"}
                    </span>
                    <span style={{ fontVariantNumeric: "tabular-nums" }}>
                      {formatMoney(share, contribution.currency)}
                    </span>
                  </div>
                );
              })}
              {activity.settlements.map((s) => (
                <div
                  key={`s${s.id}`}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "0.85rem",
                    padding: "3px 0",
                  }}
                >
                  <span className="muted">
                    {formatDate(s.date)} · {participantLabel(s.fromParticipantId, options)} →{" "}
                    {participantLabel(s.toParticipantId, options)}
                    {s.waiting && " (waiting to hear it arrived)"}
                  </span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>
                    {formatMoney(s.amountCents, contribution.currency)}
                  </span>
                </div>
              ))}
            </>
          )}
          <Link
            to={`/group/${contribution.tripId}`}
            className="btn ghost"
            style={{ marginTop: 6, display: "inline-block" }}
          >
            Open group →
          </Link>
        </div>
      </Fold>
    </div>
  );
}

export function PersonPage() {
  const { id } = useParams();
  const personId = id ? Number(id) : undefined;
  const person = usePerson(personId);
  const debts = useDebtsForPerson(personId);
  const nets = usePersonNetCents(personId);
  const breakdown = usePersonBalanceBreakdown(personId);
  const stats = usePersonStats(personId);
  const { owned } = useUnlock();
  const settings = useSettings();
  const currency = settings?.defaultCurrency ?? "USD";
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<"choose" | "debt" | "favor" | "repeat" | null>(null);
  const [editing, setEditing] = useState(false);
  const [nudging, setNudging] = useState(false);
  const primaryNet = nets?.[0]?.netCents ?? 0;
  const extraNets = nets?.slice(1) ?? [];
  const estimatedTotal = extraNets.reduce<number | null>((sum, n) => {
    if (sum === null) return null;
    const est = estimateInBase(n.netCents, n.currency, currency, settings?.fxCache);
    return est === null ? null : sum + est;
  }, primaryNet);

  if (personId === undefined) return null;

  async function remove() {
    if (!person) return;
    if (
      confirm(
        `Delete ${person.name} and all their debts? This can't be undone.`,
      )
    ) {
      feel("trash");
      try {
        await deletePerson(personId!);
      } catch (err) {
        alert(err instanceof Error ? err.message : `Couldn't delete ${person.name}.`);
        return;
      }
      navigate("/");
    }
  }

  const firstName = person ? firstNameOf(person.name) : "them";

  return (
    <div className={toneClass(balanceTone(primaryNet))}>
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
        <Hero
          net={
            primaryNet === 0
              ? "All even"
              : formatMoney(Math.abs(primaryNet), nets?.[0]?.currency ?? currency)
          }
          sub={
            primaryNet === 0
              ? "Nothing between you two"
              : primaryNet > 0
                ? `${firstName} owes you`
                : `You owe ${firstName}`
          }
        >
          {(extraNets.length > 0 || isConnected(person)) && (
            <div className="hero-pills">
              {person && <ConnectedPill person={person} />}
              {extraNets.map((n) => (
                <span key={n.currency}>
                  {formatMoney(Math.abs(n.netCents), n.currency)}{" "}
                  {n.netCents > 0 ? "owed to you" : "you owe"}
                </span>
              ))}
            </div>
          )}
          {estimatedTotal !== null && extraNets.length > 0 && (
            <p className="hint" style={{ marginTop: 10 }}>
              About {formatMoney(Math.abs(estimatedTotal), currency)} in all, using your saved
              exchange rate
            </p>
          )}
        </Hero>

        <div className="btn-row">
          {primaryNet > 0 && (
            <button className="btn primary" onClick={() => setNudging(true)}>
              Nudge
            </button>
          )}
          <Link
            className={`btn link-btn ${primaryNet > 0 ? "" : "primary"}`}
            to={`/deal/new?person=${personId}`}
          >
            New offer
          </Link>
        </div>

        <MailSection personId={personId} />
        {person && <ConnectCard person={person} />}

        <div className="section-title">On the tab</div>
        {debts && debts.length > 0 ? (
          <div className="list" ref={smooth}>
            {debts.map((d) => (
              <DebtRow key={d.id} debt={d} />
            ))}
          </div>
        ) : (
          <p className="hint">Nothing yet.</p>
        )}

        <FavorsCard personId={personId} name={firstName} />
        <RepeatsCard personId={personId} name={firstName} />

        <button className="btn block" onClick={() => setSheet("choose")}>
          Add to the tab
        </button>

        {breakdown && (breakdown.trips.length > 0 || breakdown.direct.length > 1) && (
          <section className="card">
            <div className="section-title">Breakdown</div>
            {breakdown.direct.map((d) => (
              <div
                key={d.currency}
                style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}
              >
                <span className="muted">Direct{d.currency !== currency ? ` (${d.currency})` : ""}</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatMoney(Math.abs(d.netCents), d.currency)}
                </span>
              </div>
            ))}
            {breakdown.trips.map((t) => (
              <TripBreakdownRow key={t.tripId} personId={personId} contribution={t} />
            ))}
          </section>
        )}

        {stats && (
          <section className="card">
            <Fold
              label={
                <span className="section-title" style={{ margin: 0 }}>
                  Stats
                </span>
              }
            >
                <div style={{ marginTop: 10 }}>
                  <StatGrid totals={stats.totals} currency={stats.currency} />
                </div>
                {owned && (
                  <div style={{ marginTop: 14 }}>
                    <BalanceChart points={stats.history} currency={stats.currency} />
                  </div>
                )}
                {stats.hasExcludedCurrency && (
                  <p className="muted" style={{ fontSize: "0.8rem", marginTop: 8 }}>
                    Shows activity in {stats.currency} only — foreign-currency debts are on the
                    ledger but not included here yet.
                  </p>
                )}
            </Fold>
          </section>
        )}

        <button className="btn danger block" onClick={remove}>
          Delete person
        </button>
      </main>

      {sheet === "choose" && (
        <Modal title="Add to the tab" onClose={() => setSheet(null)}>
          <div className="list" ref={smooth}>
            <AddChoice
              icon="receipt"
              title="Money"
              meta="Something already lent or paid for"
              onClick={() => setSheet("debt")}
            />
            <AddChoice
              icon="favor"
              title="A favor"
              meta="A coffee, a ride, a week of dishes"
              onClick={() => setSheet("favor")}
            />
            <AddChoice
              icon="repeat"
              title="Something that repeats"
              meta="Rent, Spotify, the electric bill"
              onClick={() => setSheet("repeat")}
            />
          </div>
        </Modal>
      )}
      {sheet === "debt" && (
        <AddDebtModal person={person!} currency={currency} onClose={() => setSheet(null)} />
      )}
      {sheet === "favor" && (
        <AddFavorModal personId={personId} name={firstName} onClose={() => setSheet(null)} />
      )}
      {sheet === "repeat" && (
        <AddRepeatModal
          personId={personId}
          name={firstName}
          currency={currency}
          onClose={() => setSheet(null)}
        />
      )}
      {nudging && person && (
        <NudgeSheet
          person={person}
          amountCents={primaryNet}
          currency={nets?.[0]?.currency ?? currency}
          onClose={() => setNudging(false)}
        />
      )}
      {editing && person && (
        <EditPersonModal person={person} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

function AddChoice({
  icon,
  title,
  meta,
  onClick,
}: {
  icon: IconName;
  title: string;
  meta: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="row" onClick={onClick}>
      <span className="avatar">
        <Icon name={icon} size={22} />
      </span>
      <span className="grow">
        <span className="title">{title}</span>
        <br />
        <span className="meta">{meta}</span>
      </span>
    </button>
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
  const [handles, setHandles] = useState(() => toHandlesDraft(person.handles));
  const [error, setError] = useState("");

  async function save() {
    if (!name.trim()) return;
    const parsed = parseHandlesDraft(handles);
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }
    await updatePerson(person.id!, {
      name: name.trim(),
      note: note.trim() || undefined,
      handles: parsed.handles,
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
      <HandlesFields draft={handles} onChange={setHandles} />
      {error && <p className="error" style={{ marginBottom: 12 }}>{error}</p>}
      <button type="button" className="btn primary block" onClick={save}>
        Save changes
      </button>
    </Modal>
  );
}

function AddDebtModal({
  person,
  currency,
  onClose,
}: {
  person: Person;
  currency: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const personId = person.id!;
  const connected = isConnected(person);
  const [tell, setTell] = useState(true);
  const [direction, setDirection] = useState<DebtDirection>("owedToMe");
  const [amount, setAmount] = useState("");
  const [debtCurrency, setDebtCurrency] = useState(currency);
  const [openedOn, setOpenedOn] = useState(toDateInputValue(Date.now()));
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
    const { date } = captured.extracted;
    if (date && date <= Date.now()) setOpenedOn(toDateInputValue(date));
  }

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
    let rate: number | undefined;
    if (interestType !== "none") {
      const parsed = parseRatePercent(ratePercent);
      if ("error" in parsed) {
        setError(parsed.error);
        return;
      }
      rate = parsed.rate;
    }
    const id = await addDebt({
      personId,
      direction,
      principalCents,
      currency: debtCurrency,
      openedAt:
        openedOn === toDateInputValue(Date.now())
          ? Date.now()
          : fromDateInputValue(openedOn),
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
    if (connected && tell) await proposeDebt((await db.debts.get(id))!);
    onClose();
    navigate(`/debt/${id}`);
  }

  return (
    <Modal title="Add a debt" onClose={onClose}>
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
        <div className="field" style={{ flex: "0 0 90px" }}>
          <label htmlFor="debt-currency">Currency</label>
          <select
            id="debt-currency"
            value={debtCurrency}
            onChange={(e) => setDebtCurrency(e.target.value)}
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
        <label htmlFor="desc">Description (optional)</label>
        <input
          id="desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Concert tickets"
        />
      </div>

      <div className="field">
        <label htmlFor="opened">Started on</label>
        <input
          id="opened"
          type="date"
          max={toDateInputValue(Date.now())}
          value={openedOn}
          onChange={(e) => setOpenedOn(e.target.value)}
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

      {connected && (
        <Switch
          label={`Send it to ${firstNameOf(person.name)}`}
          hint="It's official once they shake on it"
          on={tell}
          onChange={setTell}
        />
      )}

      {error && <p style={{ color: "var(--negative)" }}>{error}</p>}

      <button className="btn primary block" onClick={save} style={{ marginTop: 12 }}>
        Save debt
      </button>
    </Modal>
  );
}
