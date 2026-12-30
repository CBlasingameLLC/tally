import { useState } from "react";
import { Link } from "react-router-dom";
import { useSettings } from "../features/settings";
import { formatMoney } from "../lib/format";
import { buildFavorNudge, buildNudge, NUDGE_TONES, nudgeCount, type NudgeTone } from "../lib/nudge";
import { payLines } from "../lib/payLinks";
import { canShare, shareText } from "../lib/platform";
import { Modal } from "./Modal";
import { Segmented } from "./Segmented";
import { feel } from "../lib/feel";

interface Props {
  name: string;
  amountCents: number;
  currency: string;
  description?: string;
  /** Nudge about this favor instead of the money. */
  favor?: string;
  onClose: () => void;
}

/** Writes the awkward text for you. You can edit it, and you send it. */
export function NudgeSheet({ name, amountCents, currency, description, favor, onClose }: Props) {
  const settings = useSettings();
  const [tone, setTone] = useState<NudgeTone>("sweet");
  const [variant, setVariant] = useState(0);
  const [edited, setEdited] = useState<string>();
  const [status, setStatus] = useState("");

  if (!settings) return null;
  const first = name.split(/\s+/)[0];
  const lines = favor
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

  async function send() {
    const result = await shareText(text);
    if (result === "shared" || result === "copied") feel("send");
    if (result === "shared") onClose();
    else if (result === "copied") setStatus("Copied. Paste it into your chat.");
    else if (result === "failed") setStatus("Couldn't open sharing. Select the text and copy it.");
  }

  return (
    <Modal title={`Nudge ${name}`} onClose={onClose}>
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
            rows={5}
            value={text}
            onChange={(e) => setEdited(e.target.value)}
          />
        </div>
        {!favor && lines.length === 0 && currency === "USD" && (
          <p className="hint">
            <Link to="/settings" style={{ textDecoration: "underline" }}>
              Add your Venmo or Cash App
            </Link>{" "}
            and the message will include a link to pay you.
          </p>
        )}
        {status && <p role="status">{status}</p>}
        <div className="btn-row">
          <button className="btn" onClick={() => pick(tone, (variant + 1) % nudgeCount(tone, favor !== undefined))}>
            Another one
          </button>
          <button className="btn primary" onClick={send}>
            {canShare() ? "Send…" : "Copy"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
