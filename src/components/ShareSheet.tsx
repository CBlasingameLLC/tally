import { useState } from "react";
import { saveMyName } from "../features/identity";
import { useSettings } from "../features/settings";
import type { Sender, ShareMessage } from "../lib/messages";
import { canShare, copyText, shareText } from "../lib/platform";
import { shareLine } from "../lib/shareLink";
import { Modal } from "./Modal";
import { feel } from "../lib/feel";

interface Props {
  title: string;
  /** What this will do for the person receiving it. */
  hint: string;
  /** The words that go above the link. */
  text: string;
  /** Builds the message once we know who it's from. */
  message: (me: Sender) => ShareMessage;
  onClose: () => void;
}

/** Shows exactly what's about to be sent, then hands it to the system share
 *  sheet. Asks for a name the first time, since links say who they're from. */
export function ShareSheet({ title, hint, text, message, onClose }: Props) {
  const settings = useSettings();
  const [name, setName] = useState("");
  const [status, setStatus] = useState("");

  if (!settings) return null;
  const me =
    settings.myUid && settings.myName
      ? { uid: settings.myUid, name: settings.myName }
      : undefined;

  if (!me) {
    return (
      <Modal title="What should friends call you?" onClose={onClose}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) saveMyName(name);
          }}
        >
          <div className="field">
            <label htmlFor="my-name">Your name</label>
            <input
              id="my-name"
              autoFocus
              autoComplete="given-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <p className="hint" style={{ marginBottom: 14 }}>
            It goes on what you send, so they know who it's from. There's no account.
          </p>
          <button className="btn primary block" disabled={!name.trim()}>
            Continue
          </button>
        </form>
      </Modal>
    );
  }

  const line = shareLine(message(me));
  const full = `${text}\n${line}`;

  async function send() {
    const result = await shareText(full);
    if (result === "shared" || result === "copied") feel("send");
    if (result === "shared") onClose();
    else if (result === "copied") setStatus("Copied. Paste it into your chat.");
    else if (result === "failed") setStatus("Couldn't open sharing. Select the text above and copy it.");
  }

  return (
    <Modal title={title} onClose={onClose}>
      <div className="stack">
        <div className="message-preview" data-testid="share-text">
          <div>{text}</div>
          <div className="message-link">{line}</div>
        </div>
        <p className="hint">{hint} Anyone with the link can see what's in it.</p>
        {status && <p role="status">{status}</p>}
        <button className="btn primary block" onClick={send}>
          {canShare() ? "Send…" : "Copy message"}
        </button>
        {canShare() && (
          <button
            className="btn block"
            onClick={async () =>
              setStatus((await copyText(full)) ? "Copied. Paste it into your chat." : "Couldn't copy.")
            }
          >
            Copy message
          </button>
        )}
      </div>
    </Modal>
  );
}
