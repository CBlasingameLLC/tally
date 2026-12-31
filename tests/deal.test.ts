import { describe, expect, it } from "vitest";
import type { DealTerms } from "../src/db/models";
import {
  counterIdeas,
  describeChanges,
  describeExtras,
  describeTerms,
  offerHeading,
  outgoingDealMessage,
  receiveDealMessage,
  type DealOutcome,
  type DealState,
} from "../src/lib/deal";
import type { DealMessage, Sender } from "../src/lib/messages";

const me: Sender = { uid: "meUid", name: "Cayl" };
const sam: Sender = { uid: "samUid", name: "Sam" };
const T0 = new Date(2027, 0, 1).getTime();
const base: DealTerms = { amountCents: 6_000, currency: "USD", interestType: "none" };

function start(terms = base): DealState {
  return {
    uid: "deal1",
    iLend: true,
    status: "theirMove",
    rounds: [{ by: "me", terms, at: T0 }],
  };
}
function counter(deal: DealState, terms: DealTerms, at: number): DealState {
  return { ...deal, status: "theirMove", rounds: [...deal.rounds, { by: "me", terms, at }] };
}
function close(deal: DealState, status: "agreed" | "declined", at: number): DealState {
  return { ...deal, status, closedBy: "me", closedAt: at };
}
function stateOf(outcome: DealOutcome): DealState {
  if (!("deal" in outcome)) throw new Error(`expected a deal, got "${outcome.result}"`);
  return outcome.deal;
}
const send = (deal: DealState, from: Sender) => outgoingDealMessage(deal, from) as DealMessage;

describe("a negotiation between two phones", () => {
  it("goes offer, counter, accept, and both end on the same terms", () => {
    let mine = start();
    let theirs = stateOf(receiveDealMessage(undefined, send(mine, me)));
    expect(theirs).toMatchObject({ iLend: false, status: "myMove" });

    const cheaper = { ...base, amountCents: 5_000, perk: "buys the next coffee" };
    theirs = counter(theirs, cheaper, T0 + 1);
    mine = stateOf(receiveDealMessage(mine, send(theirs, sam)));
    expect(mine.status).toBe("myMove");

    mine = close(mine, "agreed", T0 + 2);
    theirs = stateOf(receiveDealMessage(theirs, send(mine, me)));
    expect(theirs).toMatchObject({ status: "agreed", closedBy: "them", closedAt: T0 + 2 });
    expect(theirs.rounds.at(-1)!.terms).toEqual(mine.rounds.at(-1)!.terms);
  });

  it("ignores a link that's opened twice, or an old one opened late", () => {
    const mine = start();
    const first = send(mine, me);
    let theirs = stateOf(receiveDealMessage(undefined, first));
    expect(receiveDealMessage(theirs, first).result).toBe("seen");
    theirs = counter(theirs, { ...base, amountCents: 1_000 }, T0 + 1);
    expect(receiveDealMessage(theirs, first).result).toBe("seen");
  });

  it("lets both sides see the other's offer when they counter at the same time", () => {
    const mine = start();
    let theirs = stateOf(receiveDealMessage(undefined, send(mine, me)));
    const mineAgain = counter(mine, { ...base, amountCents: 5_500 }, T0 + 5);
    theirs = counter(theirs, { ...base, amountCents: 4_000 }, T0 + 5);
    const meAfter = stateOf(receiveDealMessage(mineAgain, send(theirs, sam)));
    const themAfter = stateOf(receiveDealMessage(theirs, send(mineAgain, me)));
    expect(meAfter.status).toBe("myMove");
    expect(meAfter.rounds.at(-1)!.terms.amountCents).toBe(4_000);
    expect(themAfter.rounds.at(-1)!.terms.amountCents).toBe(5_500);
  });

  it("refuses an acceptance of terms that aren't the ones on the table", () => {
    const mine = counter(start(), { ...base, amountCents: 5_500 }, T0 + 1);
    const accepted = close(stateOf(receiveDealMessage(undefined, send(start(), me))), "agreed", T0 + 2);
    expect(receiveDealMessage(mine, send(accepted, sam)).result).toBe("mismatch");
  });

  it("refuses an acceptance with altered terms", () => {
    const mine = start();
    const theirs = close(stateOf(receiveDealMessage(undefined, send(mine, me))), "agreed", T0 + 2);
    const tampered = { ...send(theirs, sam), terms: { ...base, amountCents: 1 } };
    expect(receiveDealMessage(mine, tampered).result).toBe("mismatch");
  });

  it("can't reopen a closed deal or answer one it doesn't have", () => {
    const declined = close(start(), "declined", T0 + 1);
    const late = { ...send(start(), sam), senderLends: false, round: 5, at: T0 + 9 };
    expect(receiveDealMessage(declined, late).result).toBe("mismatch");
    expect(receiveDealMessage(undefined, { ...late, action: "accept" }).result).toBe("unknown");
  });

  it("has nothing to send when the other person acted last", () => {
    const theirs = stateOf(receiveDealMessage(undefined, send(start(), me)));
    expect(outgoingDealMessage(theirs, sam)).toBeNull();
  });
});

describe("counterIdeas", () => {
  it("offers each side things that help them", () => {
    const withInterest: DealTerms = {
      ...base,
      interestType: "simple",
      interestRate: 0.1,
      dueDate: T0,
      perk: "one airport ride",
    };
    expect(counterIdeas(withInterest, false).map((i) => i.label)).toEqual([
      "Drop the interest",
      "Two more weeks",
      "Without the extra",
    ]);
    expect(counterIdeas(base, true)).toHaveLength(2);
    // Every idea has to actually change something.
    for (const idea of counterIdeas(withInterest, false)) {
      expect(describeChanges(withInterest, idea.terms)).toHaveLength(1);
    }
  });
});

describe("an offer about a tab that's already running", () => {
  const running: DealTerms = { ...base, startDate: new Date(2026, 7, 1).getTime() };
  const withInterest: DealTerms = { ...running, interestType: "simple", interestRate: 0.1 };

  it("says when it started, everywhere the terms are spelled out", () => {
    expect(describeTerms(running)).toContain("on the tab since Aug 1, 2026");
    expect(describeExtras(running)).toEqual(["on the tab since Aug 1, 2026"]);
    expect(describeTerms(base).join()).not.toContain("since");
    expect(describeExtras(base)).toEqual(["no strings attached"]);
  });

  it("never mentions interest without saying it's already been adding up", () => {
    expect(describeTerms(withInterest)).toContain("10% interest since Aug 1, 2026");
    expect(describeExtras(withInterest)).toEqual(["10% interest since Aug 1, 2026"]);
    expect(describeChanges(running, withInterest)).toEqual([
      "no interest → 10% interest since Aug 1, 2026",
    ]);
  });

  it("shows a counter that moves the start date", () => {
    const moved = { ...running, startDate: new Date(2026, 5, 1).getTime() };
    expect(describeChanges(running, moved)).toEqual(["on the tab since Jun 1, 2026"]);
  });

  it("doesn't offer to lend money that's already been lent", () => {
    const from = me;
    expect(offerHeading({ from, round: 1, senderLends: true, terms: running })).toBe("Cayl says you owe");
    expect(offerHeading({ from, round: 1, senderLends: false, terms: running })).toBe("Cayl says they owe you");
    expect(offerHeading({ from, round: 1, senderLends: true, terms: base })).toBe("Cayl can spot you");
    expect(offerHeading({ from, round: 2, senderLends: true, terms: running })).toBe("Cayl countered");
  });
});
