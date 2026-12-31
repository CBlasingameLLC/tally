import { useState } from "react";
import { Link } from "react-router-dom";
import type { Person } from "../db/models";
import { isConnected, nudgeDirectly, nudgedLately } from "../features/mail";
import { useSettings } from "../features/settings";
import { formatMoney } from "../lib/format";
import { buildFavorNudge, buildNudge, NUDGE_TONES, nudgeCount, type NudgeTone } from "../lib/nudge";
import { MAX_NUDGE } from "../lib/messages";
import { payLines } from "../lib/payLinks";
import { canShare, shareText } from "../lib/platform";
import { firstName } from "../lib/who";
import { Modal } from "./Modal";
import { Segmented } from "./Segmented";
import { feel } from "../lib/feel";

interface Props {
  person: Person;
  amountCents: number;
  currency: string;
  description?: string;
  /** Nudge about this favor instead of the money. */
  favor?: string;
  /** The debt it's about, when we've both agreed to it. */
  debtUid?: string;
  onClose: () => void;
}

/** Writes the awkward text for you. You can edit it, and you send it: straight
 *  to a friend you're connected with, once a day, or as a text to anyone. */
export function NudgeSheet({
  person,
  amountCents,
  currency,
  description,
  favor,
  debtUid,
  onClose,
}: Props) {
  const settings = useSettings();
  const [tone, setTone] = useState<NudgeTone>("sweet");
  const [variant, setVariant] = useState(0);
  const [edited, setEdited] = useState<string>();
  const [status, setStatus] = useState("");
  const [byText, setByText] = useState(false);
  const [sending, setSending] = useState(false);

  if (!settings) return null;
  const first = firstName(person.name);
  const connected = isConnected(person);
  const direct = connected && !byText && !nudgedLately(person);
  // Straight to their app, where to pay me goes along by itself.
  const lines = favor || direct
    ? []
    : payLines(settings.myHandles, amountCents, currency, description ?? "our tab");
  const text =
    edited ??
    (favor ? buildFavorNudge(first, favor, tone, variant) : undefined) ??
    buildNudge({
      name: first,
      amount: formatMoney(amountCents, currency),
      description,
      tone,
      variant,
      payLines: lines,
    });

  function pick(nextTone: NudgeTone, nextVariant: number) {
    setTone(nextTone);
    setVariant(nextVariant);
    setEdited(undefined);
  }

  async function sendStraight() {
    setSending(true);
    setStatus("");
    try {
      await nudgeDirectly(person, text.trim(), debtUid);
      feel("send");
      onClose();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "That didn't go through.");
      setSending(false);
    }
  }

  async function send() {
    const result = await shareText(text);
    if (result === "shared" || result === "copied") feel("send");
    if (result === "shared") onClose();
    else if (result === "copied") setStatus("Copied. Paste it into your chat.");
    else if (result === "failed") setStatus("Couldn't open sharing. Select the text and copy it.");
  }

  return (
    <Modal title={`Nudge ${first}`} onClose={onClose}>
      <div className="stack">
        <Segmented
          label="Tone"
          value={tone}
          options={NUDGE_TONES.map((t) => ({ value: t.tone, label: t.label }))}
          onChange={(next) => pick(next, 0)}
        />
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="nudge-text">Message</label>
          <textarea
            id="nudge-text"
            rows={direct ? 3 : 5}
            maxLength={direct ? MAX_NUDGE : undefined}
            value={text}
            onChange={(e) => setEdited(e.target.value)}
          />
        </div>
        {!favor && !settings.myHandles && currency === "USD" && (
          <p className="hint">
            <Link to="/settings" style={{ textDecoration: "underline" }}>
              Add your Venmo or Cash App
            </Link>{" "}
            and it'll say how to pay you.
          </p>
        )}
        {connected && !byText && !direct && (
          <p className="hint">
            You've nudged {first} already today. Once a day is plenty, but you can still text.
          </p>
        )}
        {status && (
          <p className={direct ? "error" : undefined} role={direct ? "alert" : "status"}>
            {status}
          </p>
        )}
        <div className="btn-row">
          <button className="btn" onClick={() => pick(tone, (variant + 1) % nudgeCount(tone, favor !== undefined))}>
            Another one
          </button>
          {direct ? (
            <button
              className="btn primary"
              data-feel="none"
              disabled={sending || !text.trim()}
              onClick={sendStraight}
            >
              {sending ? "Sending…" : "Send"}
            </button>
          ) : (
            <button className="btn primary" onClick={send}>
              {canShare() ? "Send…" : "Copy"}
            </button>
          )}
        </div>
        {direct && (
          <button className="btn ghost" onClick={() => setByText(true)}>
            Send it as a text instead
          </button>
        )}
      </div>
    </Modal>
  );
}
