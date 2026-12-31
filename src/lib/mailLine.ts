// One line about something a friend sent. It's their alert's words on the other
// phone's Lock Screen and the card on its Home, both under the sender's name.

import { formatMoneyBrief } from "./format";
import type { DealMessage, ShareMessage } from "./messages";

function dealLine({ action, round, senderLends, terms }: DealMessage): string {
  const amount = formatMoneyBrief(terms.amountCents, terms.currency);
  const it = terms.description ? `${amount} for ${terms.description}` : amount;
  if (action === "accept") return `Shook on it. ${it} is on the tab.`;
  if (action === "decline") return `Walked away from ${it}.`;
  if (round > 1) return `Countered with ${it}.`;
  // Something already written down, rather than a new loan.
  if (terms.startDate !== undefined) {
    if (!senderLends) return `Says they owe you ${it}. Shake on it?`;
    return terms.description
      ? `Added you to ${terms.description}: ${amount}. Shake on it?`
      : `Added ${amount} to your tab. Shake on it?`;
  }
  return senderLends ? `Can spot you ${it}. Deal?` : `Wants to borrow ${it}. Deal?`;
}

export function mailLine(message: ShareMessage): string {
  switch (message.kind) {
    case "deal":
      return dealLine(message);
    case "payment": {
      const amount = formatMoneyBrief(message.amountCents, message.currency);
      const what = message.description ? ` for ${message.description}` : "";
      return {
        sent: `Says they sent you ${amount}${what}. Got it?`,
        received: `Got your ${amount}${what}. You're good.`,
        unseen: `Hasn't seen your ${amount}${what} yet. Check that it went through.`,
      }[message.action];
    }
    case "close": {
      const what = message.description ?? "what you owed";
      return message.status === "forgiven"
        ? `Forgave ${what}. You're off the hook.`
        : `Called it even on ${what}.`;
    }
    case "split":
      return `Wants to know what you had at ${message.title}.`;
    case "picks":
      return "Picked what they had.";
    case "friend":
      return "Said yes. You two are connected.";
    case "nudge":
      return message.text;
    case "trip":
      return `Added you to ${message.name}. Want in?`;
  }
}
