import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Header } from "../components/Header";
import { Hero, toneClass } from "../components/Hero";
import { Icon } from "../components/Icon";
import { ReceiptCapture } from "../components/ReceiptCapture";
import { ShareSheet } from "../components/ShareSheet";
import { Switch } from "../components/Switch";
import { db } from "../db/db";
import { ME_ID, type Split } from "../db/models";
import { proposeDebt } from "../features/deals/api";
import { isConnected } from "../features/mail";
import { addPerson, usePeople } from "../features/people/api";
import { addReceipt, receiptObjectUrl, useReceiptForSplit } from "../features/receipts/api";
import {
  deleteSplit,
  fromReceipt,
  newItemId,
  postSplit,
  splitMessage,
  toggleSplitParticipant,
  updateSplit,
  useDebtsForSplit,
  useSplit,
} from "../features/splits/api";
import {
  participantLabel,
  useParticipantOptions,
  type ParticipantOption,
} from "../features/trips/api";
import {
  formatDate,
  formatMoney,
  fromDateInputValue,
  listNames,
  parseMoneyToCents,
  toDateInputValue,
} from "../lib/format";
import { shareBreakdown, splitProblem, splitShares, splitTotalCents } from "../lib/split";
import { feel } from "../lib/feel";
import { firstName } from "../lib/who";

export function SplitPage() {
  const { id } = useParams();
  const splitId = id ? Number(id) : undefined;
  const split = useSplit(splitId);
  const options = useParticipantOptions();

  if (!split || !options) return null;
  return split.status === "draft" ? (
    <DraftSplit split={split} options={options} />
  ) : (
    <PostedSplit split={split} options={options} />
  );
}

/**
 * Text that saves on every keystroke. What's typed is held locally and only
 * replaced from the database while the field isn't being edited: saves come
 * back a beat late, and applying them mid-typing would drop letters.
 */
function useDraftText(saved: string) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(saved);
  useEffect(() => {
    if (document.activeElement !== ref.current) setText(saved);
  }, [saved]);
  return { ref, text, setText };
}

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">;

function TextInput({
  value,
  onChange,
  ...rest
}: InputProps & { value: string; onChange: (value: string) => void }) {
  const { ref, text, setText } = useDraftText(value);
  return (
    <input
      {...rest}
      ref={ref}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value);
      }}
    />
  );
}

function MoneyInput({
  cents,
  onChange,
  ...rest
}: InputProps & { cents: number; onChange: (cents: number) => void }) {
  const { ref, text, setText } = useDraftText(cents === 0 ? "" : (cents / 100).toFixed(2));
  return (
    <input
      {...rest}
      ref={ref}
      className="num"
      inputMode="decimal"
      placeholder="0.00"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseMoneyToCents(e.target.value) ?? 0);
      }}
    />
  );
}

function DraftSplit({ split, options }: { split: Split; options: ParticipantOption[] }) {
  const navigate = useNavigate();
  const [newName, setNewName] = useState("");
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState("");
  const id = split.id!;
  const problem = splitProblem(split);
  const people = options.filter((o) => split.participantIds.includes(o.id));
  const friends = people.filter((p) => p.id !== ME_ID);
  const shares = splitShares(split);
  const everyone = (usePeople() ?? []).filter((p) => split.participantIds.includes(p.id!));
  /** Who hears about it right away once it's on the tab. */
  const owes = everyone.filter(
    (p) =>
      isConnected(p) &&
      (split.paidByParticipantId === ME_ID || split.paidByParticipantId === p.id),
  );
  const [tell, setTell] = useState(true);
  const money = (cents: number) => formatMoney(cents, split.currency);

  async function addFriend(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setNewName("");
    await toggleSplitParticipant(id, await addPerson(name));
  }

  function updateItem(itemId: string, patch: Partial<Split["items"][number]>) {
    return updateSplit(id, (s) => ({
      items: s.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
    }));
  }

  function toggleClaim(itemId: string, participantId: number) {
    return updateSplit(id, (s) => ({
      items: s.items.map((it) =>
        it.id !== itemId
          ? it
          : {
              ...it,
              participantIds: it.participantIds.includes(participantId)
                ? it.participantIds.filter((p) => p !== participantId)
                : [...it.participantIds, participantId],
            },
      ),
    }));
  }

  async function post() {
    try {
      await postSplit(id);
      feel("paid");
      // Straight to the friends I'm connected with, for them to shake on.
      if (tell) {
        for (const debt of await db.debts.where("splitId").equals(id).toArray()) {
          if (owes.some((p) => p.id === debt.personId)) await proposeDebt(debt);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add it to the tab.");
    }
  }

  async function remove() {
    if (!confirm("Delete this receipt?")) return;
    feel("trash");
    await deleteSplit(id);
    navigate("/", { replace: true });
  }

  return (
    <div className="app">
      <Header title="Split a receipt" back />
      <main className="app-main">
        <section className="card">
          <ReceiptCapture
            onCapture={async ({ blob, extracted }) => {
              await addReceipt({ splitId: id, imageBlob: blob, extracted });
              await updateSplit(id, (s) => fromReceipt(s, extracted));
            }}
          />
          <div className="field">
            <label htmlFor="split-title">Where was it?</label>
            <TextInput
              id="split-title"
              maxLength={120}
              value={split.title}
              onChange={(title) => updateSplit(id, { title })}
              placeholder="Taco night"
            />
          </div>
          <div className="field">
            <label htmlFor="split-date">Date</label>
            <input
              id="split-date"
              type="date"
              max={toDateInputValue(Date.now())}
              value={toDateInputValue(split.date)}
              onChange={(e) =>
                e.target.value && updateSplit(id, { date: fromDateInputValue(e.target.value) })
              }
            />
          </div>
        </section>

        <section className="card">
          <div className="field">
            <label>Who was there?</label>
            <div className="chip-list">
              {options.map((o) => (
                <button
                  type="button"
                  key={o.id}
                  className={`chip ${split.participantIds.includes(o.id) ? "active" : ""}`}
                  aria-pressed={split.participantIds.includes(o.id)}
                  disabled={o.id === ME_ID}
                  onClick={() => toggleSplitParticipant(id, o.id)}
                >
                  {o.name}
                </button>
              ))}
            </div>
            <form onSubmit={addFriend} style={{ display: "flex", gap: 8 }}>
              <input
                aria-label="Add a friend"
                style={{ flex: 1 }}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Add a friend"
              />
              <button className="btn">Add</button>
            </form>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Who paid?</label>
            <div className="chip-list">
              {people.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  className={`chip ${split.paidByParticipantId === p.id ? "active" : ""}`}
                  aria-pressed={split.paidByParticipantId === p.id}
                  onClick={() => updateSplit(id, { paidByParticipantId: p.id })}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="card">
          <div className="section-title">Who had what?</div>
          {split.items.map((item) => (
            <div key={item.id} className="split-item">
              <div className="field" style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
                <TextInput
                  aria-label="Item"
                  maxLength={120}
                  style={{ flex: 1 }}
                  value={item.description}
                  onChange={(description) => updateItem(item.id, { description })}
                  placeholder="Item"
                />
                <MoneyInput
                  aria-label="Price"
                  style={{ width: 90 }}
                  cents={item.amountCents}
                  onChange={(amountCents) => updateItem(item.id, { amountCents })}
                />
                <button
                  type="button"
                  className="btn ghost danger"
                  aria-label={`Remove ${item.description || "item"}`}
                  onClick={() =>
                    updateSplit(id, (s) => ({ items: s.items.filter((it) => it.id !== item.id) }))
                  }
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              <div className="chip-list">
                {people.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    className={`chip ${item.participantIds.includes(p.id) ? "active" : ""}`}
                    aria-pressed={item.participantIds.includes(p.id)}
                    onClick={() => toggleClaim(item.id, p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn block"
            onClick={() =>
              updateSplit(id, (s) => ({
                items: [
                  ...s.items,
                  { id: newItemId(), description: "", amountCents: 0, participantIds: [] },
                ],
              }))
            }
          >
            + Add item
          </button>
          <div className="field-row" style={{ marginTop: 14 }}>
            {(
              [
                ["taxCents", "Tax"],
                ["tipCents", "Tip"],
                ["discountCents", "Discount"],
              ] as const
            ).map(([key, label]) => (
              <div className="field" key={key} style={{ marginBottom: 0 }}>
                <label htmlFor={`split-${key}`}>{label}</label>
                <MoneyInput
                  id={`split-${key}`}
                  cents={split[key]}
                  onChange={(cents) => updateSplit(id, { [key]: cents })}
                />
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="line" style={{ fontWeight: 700 }}>
            <span>Total</span>
            <span>{money(splitTotalCents(split))}</span>
          </div>
          {people.map((p) => (
            <div className="line" key={p.id}>
              <span>
                {p.name}
                {split.pickedIds.includes(p.id) && <span className="muted"> · picked their own</span>}
              </span>
              <span>{money(shares.find((s) => s.participantId === p.id)?.amountCents ?? 0)}</span>
            </div>
          ))}
        </section>

        {friends.length > 0 && split.items.length > 0 && (
          <button className="btn block" onClick={() => setSharing(true)}>
            Let friends pick their own
          </button>
        )}
        {owes.length > 0 && (
          <Switch
            label={`Send it to ${listNames(owes.map((p) => firstName(p.name)))}`}
            hint="It's official once they shake on it"
            on={tell}
            onChange={setTell}
          />
        )}
        <button className="btn primary block" disabled={problem !== null} onClick={post}>
          Put it on the tab
        </button>
        {(error || problem) && <p className={error ? "error" : "hint"}>{error || problem}</p>}
        <button className="btn danger block" onClick={remove}>
          Delete receipt
        </button>
      </main>

      {sharing && (
        <ShareSheet
          title="Let friends pick"
          hint="They tap what they had, no app needed, and send their picks back to you."
          text={`What'd you have${split.title.trim() ? ` at ${split.title.trim()}` : ""}? Tap your stuff and send it back:`}
          toAll={everyone}
          message={(me) => splitMessage(split, me, (pid) => participantLabel(pid, options))}
          onClose={() => setSharing(false)}
        />
      )}
    </div>
  );
}

function PostedSplit({ split, options }: { split: Split; options: ParticipantOption[] }) {
  const navigate = useNavigate();
  const debts = useDebtsForSplit(split.id);
  const receipt = useReceiptForSplit(split.id);
  const [url, setUrl] = useState<string>();
  const money = (cents: number) => formatMoney(cents, split.currency);

  useEffect(() => {
    if (!receipt) return;
    const objectUrl = receiptObjectUrl(receipt.imageBlob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [receipt]);

  async function remove() {
    if (
      !confirm(
        "Delete this receipt and everything it put on the tab, including payments? This can't be undone.",
      )
    ) {
      return;
    }
    feel("trash");
    await deleteSplit(split.id!);
    navigate("/", { replace: true });
  }

  return (
    <div className={toneClass("ground")}>
      <Header title={split.title} back />
      <main className="app-main">
        <Hero
          net={money(splitTotalCents(split))}
          sub={`${
            split.paidByParticipantId === ME_ID
              ? "You"
              : participantLabel(split.paidByParticipantId, options)
          } paid, ${formatDate(split.date)}`}
        />
        {split.participantIds.map((pid) => {
          const breakdown = shareBreakdown(split, pid);
          const owed = debts?.find((d) =>
            split.paidByParticipantId === ME_ID ? d.personId === pid : pid === ME_ID,
          );
          return (
            <section className="card" key={pid}>
              <div className="line" style={{ fontWeight: 700 }}>
                <span>{participantLabel(pid, options)}</span>
                <span>{money(breakdown.reduce((sum, l) => sum + l.amountCents, 0))}</span>
              </div>
              {breakdown.map((line, i) => (
                <div className="line muted" key={i}>
                  <span>{line.description}</span>
                  <span>{money(line.amountCents)}</span>
                </div>
              ))}
              {owed && (
                <Link className="btn ghost" to={`/debt/${owed.id}`}>
                  Open tab
                </Link>
              )}
            </section>
          );
        })}
        {url && <img src={url} alt="Receipt" className="receipt-photo" />}
        <button className="btn danger block" onClick={remove}>
          Delete receipt
        </button>
      </main>
    </div>
  );
}
