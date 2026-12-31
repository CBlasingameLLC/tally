// The rules of a negotiation, with no storage or UI. Both phones run this same
// logic, passing DealMessages back and forth; the phones never talk directly,
// so messages can arrive late, twice, or cross in the mail.

import type { Deal, DealTerms } from "../db/models";
import { formatDate, formatMoney, formatPercent } from "./format";
import type { DealMessage, Sender } from "./messages";
import { firstName } from "./who";

export type DealState = Pick<
  Deal,
  "uid" | "iLend" | "status" | "rounds" | "closedBy" | "closedAt"
>;

export type DealOutcome =
  /** A deal this phone hadn't seen. */
  | { result: "new"; deal: DealState }
  /** Moved the negotiation along. */
  | { result: "updated"; deal: DealState }
  /** Already handled, e.g. the same link opened twice. */
  | { result: "seen" }
  /** They answered something other than what's on the table here. */
  | { result: "mismatch" }
  /** An answer to a deal this phone doesn't have. */
  | { result: "unknown" };

export function currentTerms(deal: Pick<Deal, "rounds">): DealTerms {
  return deal.rounds[deal.rounds.length - 1].terms;
}

export function sameTerms(a: DealTerms, b: DealTerms): boolean {
  return (
    a.amountCents === b.amountCents &&
    a.currency === b.currency &&
    a.description === b.description &&
    a.interestType === b.interestType &&
    a.interestRate === b.interestRate &&
    a.compoundPeriodsPerYear === b.compoundPeriodsPerYear &&
    a.dueDate === b.dueDate &&
    a.perk === b.perk &&
    a.startDate === b.startDate
  );
}

/** Work out what an incoming message does to a deal. Pure: returns the new
 *  state instead of changing anything. */
export function receiveDealMessage(
  deal: DealState | undefined,
  message: DealMessage,
): DealOutcome {
  const { action, terms, note, at } = message;

  if (!deal) {
    if (action !== "offer") return { result: "unknown" };
    return {
      result: "new",
      deal: {
        uid: message.dealUid,
        iLend: !message.senderLends,
        status: "myMove",
        rounds: [{ by: "them", terms, note, at }],
      },
    };
  }

  // Whoever lends is fixed when the deal starts.
  if (deal.iLend === message.senderLends) return { result: "mismatch" };

  const alreadySeen = deal.rounds.some(
    (r) => r.by === "them" && r.at === at && sameTerms(r.terms, terms),
  );

  if (action === "offer") {
    if (alreadySeen) return { result: "seen" };
    if (deal.status === "agreed" || deal.status === "declined") return { result: "mismatch" };
    // An offer older than what's on the table is an old link. The same round
    // number with my offer on the table means we both countered at once — then
    // theirs still counts, and it's my move.
    const last = deal.rounds[deal.rounds.length - 1];
    const crossed = message.round === deal.rounds.length && last.by === "me";
    if (message.round <= deal.rounds.length && !crossed) return { result: "seen" };
    return {
      result: "updated",
      deal: {
        ...deal,
        status: "myMove",
        rounds: [...deal.rounds, { by: "them", terms, note, at }],
      },
    };
  }

  const status = action === "accept" ? "agreed" : "declined";
  if (deal.status === "agreed" || deal.status === "declined") {
    return deal.status === status && sameTerms(currentTerms(deal), terms)
      ? { result: "seen" }
      : { result: "mismatch" };
  }
  // They can only answer the offer I last made.
  const mine = deal.rounds[deal.rounds.length - 1];
  if (mine.by !== "me" || !sameTerms(mine.terms, terms)) return { result: "mismatch" };
  return {
    result: "updated",
    deal: { ...deal, status, closedBy: "them", closedAt: at },
  };
}

/** The same deal as the other phone would tell it. */
function mirror(deal: DealState): DealState {
  const swap = (who: "me" | "them") => (who === "me" ? "them" : "me");
  return {
    ...deal,
    iLend: !deal.iLend,
    status:
      deal.status === "myMove" ? "theirMove" : deal.status === "theirMove" ? "myMove" : deal.status,
    rounds: deal.rounds.map((r) => ({ ...r, by: swap(r.by) })),
    closedBy: deal.closedBy && swap(deal.closedBy),
  };
}

/** Work out what a message I sent from somewhere else (iMessage) does to my
 *  own copy: whatever it does to theirs, seen from this side. */
export function recordSentMessage(deal: DealState | undefined, message: DealMessage): DealOutcome {
  const outcome = receiveDealMessage(deal && mirror(deal), message);
  return "deal" in outcome ? { ...outcome, deal: mirror(outcome.deal) } : outcome;
}

/** The message that tells the other person where I've left things, or null when
 *  they're the ones who acted last. Derived from the deal, so a link that got
 *  lost can always be sent again. */
export function outgoingDealMessage(
  deal: DealState,
  me: Sender,
  to?: string,
): DealMessage | null {
  const last = deal.rounds[deal.rounds.length - 1];
  const base = {
    kind: "deal" as const,
    dealUid: deal.uid,
    from: me,
    to: to && firstName(to).slice(0, 60),
    round: deal.rounds.length,
    senderLends: deal.iLend,
    terms: last.terms,
  };
  if (deal.status === "theirMove") {
    return { ...base, action: "offer", note: last.note, at: last.at };
  }
  if ((deal.status === "agreed" || deal.status === "declined") && deal.closedBy === "me") {
    return {
      ...base,
      action: deal.status === "agreed" ? "accept" : "decline",
      at: deal.closedAt!,
    };
  }
  return null;
}

/** Taking back my last move, while it hasn't been sent: the deal as it was
 *  before, or null when there's nothing before it (my opening offer). */
export function takeBack(deal: DealState): DealState | null {
  if (deal.closedBy === "me") {
    return { ...deal, status: "myMove", closedBy: undefined, closedAt: undefined };
  }
  if (deal.status === "theirMove" && deal.rounds.length > 1) {
    return { ...deal, status: "myMove", rounds: deal.rounds.slice(0, -1) };
  }
  return null;
}

// ---------- Wording ----------

function interestText(terms: DealTerms): string {
  if (terms.interestType === "none") return "no interest";
  const rate = `${formatPercent(terms.interestRate ?? 0)} interest`;
  // Interest that's already been running has to say so before anyone agrees.
  return terms.startDate === undefined ? rate : `${rate} since ${formatDate(terms.startDate)}`;
}

/** Only a tab that was already written down has a start date (proposeDebt). */
function startText(terms: DealTerms): string[] {
  return terms.startDate === undefined || terms.interestType !== "none"
    ? []
    : [`on the tab since ${formatDate(terms.startDate)}`];
}

/** Who's offering what, to go above or before the amount. */
export function offerHeading({
  from: { name },
  round,
  senderLends,
  terms,
}: Pick<DealMessage, "from" | "round" | "senderLends" | "terms">): string {
  if (round > 1) return `${name} countered`;
  if (terms.startDate !== undefined) {
    return senderLends ? `${name} says you owe` : `${name} says they owe you`;
  }
  return senderLends ? `${name} can spot you` : `${name} wants to borrow`;
}

/** Terms as short facts: "$60.00", "no interest", "back by Jan 5, 2027". */
export function describeTerms(terms: DealTerms): string[] {
  return [
    formatMoney(terms.amountCents, terms.currency),
    interestText(terms),
    ...(terms.dueDate ? [`back by ${formatDate(terms.dueDate)}`] : ["no deadline"]),
    ...startText(terms),
    ...(terms.perk ? [`plus: ${terms.perk}`] : []),
  ];
}

/** Everything about the terms besides the amount, for showing next to it. */
export function describeExtras(terms: DealTerms): string[] {
  const extras = [
    ...(terms.interestType === "none" ? startText(terms) : [interestText(terms)]),
    ...(terms.dueDate ? [`back by ${formatDate(terms.dueDate)}`] : []),
    ...(terms.perk ? [`plus: ${terms.perk}`] : []),
  ];
  return extras.length > 0 ? extras : ["no strings attached"];
}

/** What changed between two offers, as "before → after" lines. */
export function describeChanges(before: DealTerms, after: DealTerms): string[] {
  const changes: string[] = [];
  if (before.amountCents !== after.amountCents || before.currency !== after.currency) {
    changes.push(
      `${formatMoney(before.amountCents, before.currency)} → ${formatMoney(after.amountCents, after.currency)}`,
    );
  }
  if (interestText(before) !== interestText(after)) {
    changes.push(`${interestText(before)} → ${interestText(after)}`);
  }
  if (before.dueDate !== after.dueDate) {
    const by = (t: DealTerms) => (t.dueDate ? formatDate(t.dueDate) : "no deadline");
    changes.push(`${by(before)} → ${by(after)}`);
  }
  if (before.startDate !== after.startDate) changes.push(...startText(after));
  if (before.perk !== after.perk) {
    changes.push(after.perk ? `plus: ${after.perk}` : `without: ${before.perk}`);
  }
  return changes;
}

// ---------- Counter-offer shortcuts ----------

export interface CounterIdea {
  label: string;
  terms: DealTerms;
}

/** One-tap counters that make sense for the offer on the table. Each favors
 *  whoever is countering — it's a negotiation. */
export function counterIdeas(terms: DealTerms, iLend: boolean): CounterIdea[] {
  const ideas: CounterIdea[] = [];
  const twoWeeks = (ms: number, weeks: number) => {
    const d = new Date(ms);
    d.setDate(d.getDate() + weeks * 7);
    return d.getTime();
  };
  if (iLend) {
    if (!terms.perk) {
      ideas.push({ label: "Fine, but you buy coffee", terms: { ...terms, perk: "buys the next coffee" } });
    }
    if (terms.interestType === "none") {
      ideas.push({
        label: "5% for my troubles",
        terms: { ...terms, interestType: "simple", interestRate: 0.05 },
      });
    }
  } else {
    if (terms.interestType !== "none") {
      ideas.push({
        label: "Drop the interest",
        terms: {
          ...terms,
          interestType: "none",
          interestRate: undefined,
          compoundPeriodsPerYear: undefined,
        },
      });
    }
    if (terms.dueDate) {
      ideas.push({
        label: "Two more weeks",
        terms: { ...terms, dueDate: twoWeeks(terms.dueDate, 2) },
      });
    }
    if (terms.perk) ideas.push({ label: "Without the extra", terms: { ...terms, perk: undefined } });
  }
  return ideas;
}

export const PERK_IDEAS = [
  "buys the next coffee",
  "does the dishes for a week",
  "shotgun for a month",
  "picks the next movie",
  "one airport ride",
];

/** Names one move in a negotiation, so a later one is never mistaken for it. */
export function moveKey({ action, round }: Pick<DealMessage, "action" | "round">): string {
  return `${action}-${round}`;
}

/** True when the other person already has my last move, from Messages. */
export function isInChat(deal: DealState & Pick<Deal, "chatMove">): boolean {
  const mine = outgoingDealMessage(deal, { uid: "", name: "" });
  return mine !== null && moveKey(mine) === deal.chatMove;
}
