import { useState } from "react";
import type { Person } from "../db/models";
import { mySender } from "../features/identity";
import { isConnected, sendTo } from "../features/mail";
import { useSettings } from "../features/settings";
import { feel } from "../lib/feel";
import { listNames } from "../lib/format";
import { LINK_CARDS, linkCard } from "../lib/linkCards";
import { mailLine } from "../lib/mailLine";
import { fitsBubble, type Sender, type ShareMessage } from "../lib/messages";
import { canShare, copyText, nativeExtras, shareText } from "../lib/platform";
import { shareLine, shareLink } from "../lib/shareLink";
import { firstName } from "../lib/who";
import { Art } from "./Art";
import { askAboutTheApp, GetTheApp } from "./GetTheApp";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { NameForm } from "./NameForm";

interface Props {
  title: string;
  /** What this will do for the person receiving it. */
  hint: string;
  /** The words that go above the link. */
  text: string;
  /** Who it's going to, when it's one friend. */
  to?: Person;
  /** Everybody it's for, when the same thing goes to several. */
  toAll?: Person[];
  /** Builds the message once we know who it's from. */
  message: (me: Sender) => ShareMessage;
  /** Off it went, as far as we can tell. */
  onSent?: (message: ShareMessage, how: "link" | "bubble" | "direct") => void;
  onClose: () => void;
}

/** Shows exactly what's about to be sent, then hands it to Messages or the
 *  system share sheet, or straight to friends I'm connected with. Asks for a
 *  name the first time, since what's sent says who it's from. */
export function ShareSheet({ title, hint, text, to, toAll, message, onSent, onClose }: Props) {
  const settings = useSettings();
  const [status, setStatus] = useState("");
  const [byLink, setByLink] = useState(false);
  const [sending, setSending] = useState(false);
  // Kept once it's sent: sending can change what `message` would build.
  const [sent, setSent] = useState(false);

  if (!settings) return null;
  if (sent) {
    return (
      <Modal title="Keep it on your phone" onClose={onClose}>
        <GetTheApp onClose={onClose} />
      </Modal>
    );
  }

  const me = mySender(settings);
  if (!me) {
    return (
      <Modal title="What should friends call you?" onClose={onClose}>
        <NameForm />
      </Modal>
    );
  }

  const outgoing = message(me);
  const link = shareLink(outgoing);
  const line = shareLine(outgoing);
  const full = `${text}\n${line}`;
  const native = nativeExtras();
  const friend = to && firstName(to.name);
  const everyone = toAll ?? (to ? [to] : []);
  const connected = everyone.filter(isConnected);
  const others = everyone.filter((p) => !isConnected(p));

  async function sendStraight() {
    setSending(true);
    setStatus("");
    try {
      for (const person of connected) await sendTo(person, outgoing);
      feel("send");
      onSent?.(outgoing, "direct");
      if (others.length === 0) onClose();
      else setByLink(true);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "That didn't go through.");
    } finally {
      setSending(false);
    }
  }

  if (connected.length > 0 && !byLink) {
    const names = listNames(connected.map((p) => firstName(p.name)));
    return (
      <Modal title={title} onClose={onClose}>
        <div className="stack">
          <div className="message-preview" data-testid="share-text" data-line={line}>
            {mailLine(outgoing)}
          </div>
          <p className="hint">{hint}</p>
          {status && (
            <p className="error" role="alert">
              {status}
            </p>
          )}
          <button
            className="btn primary block"
            data-feel="none"
            disabled={sending}
            onClick={sendStraight}
          >
            {sending ? "Sending…" : `Send to ${names}`}
          </button>
          <button className="btn block" onClick={() => setByLink(true)}>
            {others.length > 0 ? "Send everyone a link" : "Send a link instead"}
          </button>
        </div>
      </Modal>
    );
  }

  async function sendLink() {
    const result = await shareText(link ? text : full, link);
    if (result === "shared" || result === "copied") {
      feel("send");
      onSent?.(outgoing, "link");
    }
    if (result === "shared") {
      if (askAboutTheApp(settings!)) setSent(true);
      else onClose();
    } else if (result === "copied") setStatus("Copied. Paste it into your chat.");
    else if (result === "failed") {
      setStatus("Couldn't open sharing. Select the text above and copy it.");
    }
  }

  async function sendBubble() {
    if (!fitsBubble(outgoing)) return;
    try {
      if (!(await native!.sendBubble(outgoing, to?.handles?.phone))) return;
      feel("send");
      onSent?.(outgoing, "bubble");
      onClose();
    } catch (err) {
      setStatus(err instanceof Error && err.message ? err.message : "Messages wouldn't open.");
    }
  }

  async function copy() {
    const copied = await copyText(full);
    setStatus(copied ? "Copied. Paste it into your chat." : "Couldn't copy.");
    if (copied) onSent?.(outgoing, "link");
  }

  const bubbles = native && link && fitsBubble(outgoing);
  const card = LINK_CARDS[linkCard(outgoing)];
  const linkButton = (primary: boolean) => (
    <button className={`btn block ${primary ? "primary" : ""}`} onClick={sendLink}>
      {!canShare() ? "Copy message" : native ? (primary ? "Send a link" : "Send a link instead") : "Send…"}
    </button>
  );
  return (
    <Modal title={title} onClose={onClose}>
      <div className="stack">
        <div className="outgoing" data-testid="share-text" data-line={line}>
          <div className="message-preview">{text}</div>
          {link ? (
            <div className="link-card">
              <div className={`link-card-art ${card.art}`}>
                {card.art === "receipt" ? <Icon name="receipt" size={64} /> : <Art name={card.art} />}
              </div>
              <b>{card.title}</b>
              <span>{new URL(link).host}</span>
            </div>
          ) : (
            <div className="message-preview message-link">{line}</div>
          )}
        </div>
        <p className="hint">
          {hint}
          {outgoing.kind !== "friend" && " Anyone with the link can see what's in it."}
        </p>
        {status && <p role="status">{status}</p>}
        {bubbles && to?.hasApp ? (
          <>
            <button className="btn primary block" onClick={sendBubble}>
              Send in Messages
            </button>
            {linkButton(false)}
          </>
        ) : (
          <>
            {linkButton(true)}
            {bubbles && (
              <button className="btn block" onClick={sendBubble}>
                {friend ? `${friend} has the app: send a bubble` : "They have the app: send a bubble"}
              </button>
            )}
          </>
        )}
        {canShare() && (
          <button className="btn ghost" onClick={copy}>
            Copy message
          </button>
        )}
      </div>
    </Modal>
  );
}
