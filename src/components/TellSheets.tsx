import type { Deal, Debt, Payment, Person } from "../db/models";
import { dealTold } from "../features/deals/api";
import { closeMessage, paymentMessage } from "../features/payments/shared";
import { closeTold, paymentTold } from "../features/untold";
import { currentTerms, describeTerms, moveKey, outgoingDealMessage } from "../lib/deal";
import { formatMoney } from "../lib/format";
import { firstName } from "../lib/who";
import { ShareSheet } from "./ShareSheet";

/** The words that go with a deal, depending on where things stand. */
function dealText(deal: Deal, name: string): string {
  const terms = currentTerms(deal);
  const summary = describeTerms(terms).join(", ");
  if (deal.status === "agreed") return `Deal, ${name}! 🤝 ${summary}. Tap to put it on your tab:`;
  if (deal.status === "declined") return `Gonna pass on this one, ${name}:`;
  const what = terms.description ? ` for ${terms.description}` : "";
  if (deal.rounds.length > 1) return `Counteroffer, ${name}: ${summary}${what}. Deal?`;
  if (terms.startDate !== undefined) {
    const whose = deal.iLend ? "you owe me" : "I owe you";
    return `${name}, can we shake on what ${whose}${what}? ${summary}. Deal?`;
  }
  return deal.iLend
    ? `${name}, I can spot you${what}: ${summary}. Deal?`
    : `${name}, can you spot me${what}? ${summary}. Deal?`;
}

/** Send my last move in a deal: an offer, a counter, or my answer. */
export function DealSheet({
  deal,
  person,
  onClose,
}: {
  deal: Deal;
  person: Person;
  onClose: () => void;
}) {
  const name = firstName(person.name);
  return (
    <ShareSheet
      title={`Send to ${name}`}
      hint={
        deal.status === "theirMove"
          ? `${name} can shake on it, counter, or walk away.`
          : `Opening it updates ${name}'s copy.`
      }
      text={dealText(deal, name)}
      to={person}
      message={(me) => outgoingDealMessage(deal, me, name)!}
      onSent={(message, how) =>
        dealTold(
          deal.id!,
          how === "bubble" && message.kind === "deal" ? moveKey(message) : undefined,
        )
      }
      onClose={onClose}
    />
  );
}

/** Tell the other person about a payment on a debt you've both agreed to. */
export function PaymentSheet({
  debt,
  payment,
  person,
  onClose,
}: {
  debt: Debt;
  payment: Payment;
  person: Person;
  onClose: () => void;
}) {
  const name = firstName(person.name);
  const amount = formatMoney(payment.amountCents, debt.currency);
  const what = debt.description ? ` for ${debt.description}` : "";
  const iPaid = debt.direction === "iOwe";
  return (
    <ShareSheet
      title={`Tell ${name}`}
      hint={
        iPaid
          ? `Once ${name} taps "Got it" and sends that back, it comes off both your tabs.`
          : `Opening it takes ${amount} off ${name}'s copy too.`
      }
      text={
        iPaid
          ? `Sent you ${amount}${what}${payment.note ? ` (${payment.note})` : ""}. Got it?`
          : `Got your ${amount}${what}, thank you! 🙌`
      }
      to={person}
      message={(me) => paymentMessage(debt, payment, me, iPaid ? "sent" : "received")}
      onSent={() => paymentTold(payment.id!)}
      onClose={onClose}
    />
  );
}

/** Tell them I forgave it, or called it even. */
export function CloseSheet({
  debt,
  person,
  onClose,
}: {
  debt: Debt;
  person: Person;
  onClose: () => void;
}) {
  const name = firstName(person.name);
  return (
    <ShareSheet
      title={`Tell ${name}`}
      hint={`Opening it clears ${name}'s copy too.`}
      text={
        debt.status === "forgiven"
          ? `Forget about ${debt.description || "what you owe me"}, ${name}. We're good. ⛓️‍💥`
          : `We're all square on ${debt.description || "our tab"}, ${name} 🤝`
      }
      to={person}
      message={(me) => closeMessage(debt, me)}
      onSent={() => closeTold(debt.id!)}
      onClose={onClose}
    />
  );
}
