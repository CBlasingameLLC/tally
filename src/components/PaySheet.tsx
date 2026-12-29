import { useState } from "react";
import type { Person } from "../db/models";
import { updatePerson } from "../features/people/api";
import { formatMoney, parseMoneyToCents } from "../lib/format";
import { PAY_METHOD_LABELS, payOptions, type PayMethod, type PayOption } from "../lib/payLinks";
import { copyText } from "../lib/platform";
import {
  HandlesFields,
  parseHandlesDraft,
  toHandlesDraft,
} from "./HandlesFields";
import { Modal } from "./Modal";

interface Props {
  person: Person;
  outstandingCents: number;
  currency: string;
  description?: string;
  /** Whether the other person will be asked to confirm. */
  needsConfirmation: boolean;
  onPaid: (amountCents: number, note: string | undefined) => Promise<void>;
  onClose: () => void;
}

/** Pay someone back: opens their payment app, then asks whether it went
 *  through — other apps never report back. */
export function PaySheet({
  person,
  outstandingCents,
  currency,
  description,
  needsConfirmation,
  onPaid,
  onClose,
}: Props) {
  const [amount, setAmount] = useState((outstandingCents / 100).toFixed(2));
  const [used, setUsed] = useState<PayMethod>();
  const [copied, setCopied] = useState("");
  const [editingHandles, setEditingHandles] = useState(false);
  const [draft, setDraft] = useState(() => toHandlesDraft(person.handles));
  const [error, setError] = useState("");

  const cents = parseMoneyToCents(amount) ?? 0;
  const options = payOptions(person.handles, cents, currency, description ?? "our tab");
  const first = person.name.split(/\s+/)[0];

  async function choose(option: PayOption) {
    setUsed(option.method);
    if (option.copy) {
      setCopied(
        (await copyText(option.copy))
          ? `Copied ${option.copy}. Send it from your bank's app.`
          : `Send it from your bank's app to ${option.copy}.`,
      );
    }
  }

  async function saveHandles() {
    const parsed = parseHandlesDraft(draft);
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }
    setError("");
    await updatePerson(person.id!, { handles: parsed.handles });
    setEditingHandles(false);
  }

  async function done() {
    if (cents <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    await onPaid(cents, used && PAY_METHOD_LABELS[used]);
  }

  if (editingHandles) {
    return (
      <Modal title={`How does ${first} get paid?`} onClose={() => setEditingHandles(false)}>
        <HandlesFields draft={draft} onChange={setDraft} />
        {error && <p className="error" style={{ marginBottom: 12 }}>{error}</p>}
        <button className="btn primary block" onClick={saveHandles}>
          Save
        </button>
      </Modal>
    );
  }

  return (
    <Modal title={`Pay ${first}`} onClose={onClose}>
      <div className="stack">
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="pay-sheet-amount">Amount</label>
          <input
            id="pay-sheet-amount"
            className="num"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        {cents > 0 && cents < outstandingCents && (
          <p className="hint">
            {formatMoney(outstandingCents - cents, currency)} will still be on the tab.
          </p>
        )}

        {options.map((option) =>
          option.url ? (
            <a
              key={option.method}
              className="row"
              href={option.url}
              target={option.url.startsWith("http") ? "_blank" : undefined}
              rel="noreferrer"
              onClick={() => choose(option)}
            >
              <PayOptionLabel option={option} />
            </a>
          ) : (
            <button key={option.method} type="button" className="row" onClick={() => choose(option)}>
              <PayOptionLabel option={option} />
            </button>
          ),
        )}
        {currency === "USD" ? (
          <button className="btn ghost" onClick={() => setEditingHandles(true)}>
            {options.length > 0 ? `Edit how ${first} gets paid` : `Add ${first}'s Venmo, Cash App or phone`}
          </button>
        ) : (
          <p className="hint">Payment links only work for US dollars.</p>
        )}

        {copied && <p role="status">{copied}</p>}
        {error && <p className="error">{error}</p>}
        <button className="btn primary block" onClick={done}>
          I sent {cents > 0 ? formatMoney(cents, currency) : "it"}
        </button>
        {needsConfirmation && (
          <p className="hint">
            It comes off the tab once {first} confirms they got it.
          </p>
        )}
      </div>
    </Modal>
  );
}

function PayOptionLabel({ option }: { option: PayOption }) {
  return (
    <span className="grow">
      <span className="title">{option.label}</span>
      <br />
      <span className="meta">{option.hint}</span>
    </span>
  );
}
