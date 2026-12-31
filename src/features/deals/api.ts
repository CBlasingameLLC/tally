import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Deal, DealTerms, Debt } from "../../db/models";
import { currentTerms, receiveDealMessage, recordSentMessage, takeBack } from "../../lib/deal";
import type { DealMessage } from "../../lib/messages";
import { newUid } from "../../lib/uid";
import { isFrom } from "../../lib/who";
import { deleteDebts } from "../debts/api";
import { linkSender } from "../identity";
import { addReminder, syncNativeReminders } from "../reminders/api";

export function useDeal(id: number | undefined): Deal | undefined {
  return useLiveQuery(() => (id === undefined ? undefined : db.deals.get(id)), [id]);
}

/** Negotiations still going, the ones waiting on me first. */
export function useOpenDeals(): Deal[] | undefined {
  return useLiveQuery(async () => {
    const deals = await db.deals.where("status").anyOf("myMove", "theirMove").toArray();
    return deals.sort(
      (a, b) =>
        Number(b.status === "myMove") - Number(a.status === "myMove") ||
        b.updatedAt - a.updatedAt,
    );
  });
}

export function useDealForDebt(debtId: number | undefined): Deal | undefined {
  return useLiveQuery(
    () =>
      debtId === undefined
        ? undefined
        : db.deals.where("debtId").equals(debtId).last(),
    [debtId],
  );
}

/** Tidy terms into exactly what the other phone will decode, so the two copies
 *  compare equal. */
function cleanTerms(terms: DealTerms): DealTerms {
  const text = (value?: string) => value?.trim().slice(0, 120).trim() || undefined;
  const interest = terms.interestType !== "none";
  return {
    amountCents: terms.amountCents,
    currency: terms.currency,
    description: text(terms.description),
    interestType: terms.interestType,
    interestRate: interest ? terms.interestRate : undefined,
    compoundPeriodsPerYear:
      terms.interestType === "compound" ? (terms.compoundPeriodsPerYear ?? 12) : undefined,
    dueDate: terms.dueDate,
    perk: text(terms.perk),
    startDate: terms.startDate,
  };
}

const cleanNote = (note?: string) => note?.trim().slice(0, 280).trim() || undefined;

/** Open a negotiation with an offer. Nothing touches either balance yet. */
export async function startDeal(input: {
  personId: number;
  iLend: boolean;
  terms: DealTerms;
  note?: string;
  debtId?: number;
}): Promise<number> {
  const now = Date.now();
  return db.deals.add({
    uid: newUid(),
    personId: input.personId,
    iLend: input.iLend,
    debtId: input.debtId,
    status: "theirMove",
    rounds: [
      { by: "me", terms: cleanTerms(input.terms), note: cleanNote(input.note), at: now },
    ],
    untold: true,
    createdAt: now,
    updatedAt: now,
  });
}

/** Whether a debt can be put to the other person as it stands. One with
 *  payments already recorded can't: the terms alone wouldn't carry them. */
export function canProposeDebt(debt: Debt, paymentCount: number): boolean {
  return debt.status === "open" && !debt.uid && paymentCount === 0;
}

/** Ask the other person to agree to a debt I've already written down. */
export async function proposeDebt(debt: Debt): Promise<number> {
  return startDeal({
    personId: debt.personId,
    iLend: debt.direction === "owedToMe",
    debtId: debt.id,
    terms: {
      amountCents: debt.principalCents,
      currency: debt.currency,
      description: debt.description,
      interestType: debt.interestType,
      interestRate: debt.interestRate,
      compoundPeriodsPerYear: debt.compoundPeriodsPerYear,
      dueDate: debt.dueDate,
      perk: debt.perk,
      startDate: debt.openedAt,
    },
  });
}

export async function counterDeal(id: number, terms: DealTerms, note?: string): Promise<void> {
  const now = Date.now();
  await db.transaction("rw", db.deals, async () => {
    const deal = await db.deals.get(id);
    if (deal?.status !== "myMove") return;
    await db.deals.update(id, {
      status: "theirMove",
      rounds: [
        ...deal.rounds,
        { by: "me", terms: cleanTerms(terms), note: cleanNote(note), at: now },
      ],
      untold: true,
      updatedAt: now,
    });
  });
}

/** Turn an agreed deal into a debt (or update the debt it was about). Runs in
 *  one transaction with the status change, so opening a link twice can't make
 *  two debts. */
async function closeAsAgreed(deal: Deal, patch: Partial<Deal>): Promise<number> {
  const terms = currentTerms(deal);
  const agreedTerms: Partial<Debt> & Pick<Debt, "principalCents" | "currency" | "interestType"> = {
    uid: deal.uid,
    principalCents: terms.amountCents,
    currency: terms.currency,
    description: terms.description,
    interestType: terms.interestType,
    interestRate: terms.interestRate,
    compoundPeriodsPerYear: terms.compoundPeriodsPerYear,
    dueDate: terms.dueDate,
    perk: terms.perk,
  };
  const existing = deal.debtId === undefined ? undefined : await db.debts.get(deal.debtId);
  let debtId: number;
  if (existing) {
    debtId = existing.id!;
    await db.debts.update(debtId, {
      ...agreedTerms,
      ...(terms.startDate !== undefined && { openedAt: terms.startDate }),
    });
  } else {
    debtId = await db.debts.add({
      ...agreedTerms,
      personId: deal.personId,
      direction: deal.iLend ? "owedToMe" : "iOwe",
      openedAt: terms.startDate ?? patch.closedAt ?? Date.now(),
      status: "open",
      createdAt: Date.now(),
    });
  }
  // Whoever borrows is the one who sweetened it, so they owe the extra too.
  if (terms.perk && (await db.favors.where("debtId").equals(debtId).count()) === 0) {
    await db.favors.add({
      personId: deal.personId,
      direction: deal.iLend ? "owedToMe" : "iOwe",
      what: terms.perk,
      debtId,
      createdAt: Date.now(),
    });
  }
  await db.deals.update(deal.id!, { ...patch, debtId, updatedAt: Date.now() });
  return debtId;
}

/** Reminders talk to the OS, so they're set up after the transaction. */
async function remindAboutDueDate(debtId: number): Promise<void> {
  const debt = await db.debts.get(debtId);
  if (debt?.dueDate && (await db.reminders.where("debtId").equals(debtId).count()) === 0) {
    await addReminder(debtId, debt.dueDate);
  } else {
    await syncNativeReminders(debtId);
  }
}

export async function acceptDeal(id: number): Promise<void> {
  const debtId = await db.transaction("rw", db.deals, db.debts, db.favors, async () => {
    const deal = await db.deals.get(id);
    if (deal?.status !== "myMove") return undefined;
    return closeAsAgreed(deal, {
      status: "agreed",
      closedBy: "me",
      closedAt: Date.now(),
      untold: true,
    });
  });
  if (debtId !== undefined) await remindAboutDueDate(debtId);
}

export async function declineDeal(id: number): Promise<void> {
  await db.transaction("rw", db.deals, async () => {
    const deal = await db.deals.get(id);
    if (deal?.status !== "myMove") return;
    const now = Date.now();
    await db.deals.update(id, {
      status: "declined",
      closedBy: "me",
      closedAt: now,
      untold: true,
      updatedAt: now,
    });
  });
}

/** My last move is on its way to them. `inChat` names it when it went out as a
 *  bubble. */
export async function dealTold(id: number, inChat?: string): Promise<void> {
  await db.deals.update(id, { untold: undefined, ...(inChat && { chatMove: inChat }) });
}

/** Whether `undoDeal` would work: it hasn't been sent, and undoing it wouldn't
 *  lose anything written down since. */
export async function canUndoDeal(deal: Deal): Promise<boolean> {
  if (!deal.untold || !takeBack(deal)) return false;
  if (deal.status !== "agreed") return true;
  const debt = await db.debts.get(deal.debtId!);
  // A debt that was already there took on the agreed terms; the old ones are gone.
  return (
    debt !== undefined &&
    debt.createdAt >= deal.closedAt! &&
    debt.status === "open" &&
    (await db.payments.where("debtId").equals(debt.id!).count()) === 0
  );
}

/** Take back an answer or a counter nobody has been told about. */
export async function undoDeal(id: number): Promise<void> {
  const deal = await db.deals.get(id);
  if (!deal || !(await canUndoDeal(deal))) return;
  const made = deal.status === "agreed" ? deal.debtId : undefined;
  await db.deals.update(id, {
    ...takeBack(deal),
    untold: undefined,
    ...(made !== undefined && { debtId: undefined }),
    updatedAt: Date.now(),
  });
  // Only now that the deal has let go of it, or it would go too.
  if (made !== undefined) await deleteDebts([made]);
}

/** Forget a negotiation. The debt it was about or became, if any, stays. */
export async function deleteDeal(id: number): Promise<void> {
  await db.deals.delete(id);
}

export type ReceivedDeal =
  | { ok: true; dealId: number }
  /** "stranger": this deal is with someone else. Nothing changed; if it really
   *  is them, say so with `linkSender` and try again. */
  | { ok: false; reason: "mismatch" | "unknown" | "stranger" };

/** Apply a deal link from someone. `who` says who that is, and is only asked
 *  when the deal is new here: after that, it's whoever the deal is with. */
export async function receiveDeal(
  message: DealMessage,
  who: number | (() => Promise<number>),
): Promise<ReceivedDeal> {
  const existing = await db.deals.where("uid").equals(message.dealUid).first();
  if (!existing && message.action !== "offer") return { ok: false, reason: "unknown" };
  let personId = existing?.personId;
  if (personId !== undefined) {
    const person = await db.people.get(personId);
    if (!person || !isFrom(person, message.from)) return { ok: false, reason: "stranger" };
  } else {
    personId = typeof who === "number" ? who : await who();
  }
  const received = await applyDealMessage(message, personId, receiveDealMessage);
  if (received.ok) await linkSender(personId, message.from);
  return received;
}

/** Catch this phone up on a deal message I sent from iMessage. Safe to repeat. */
export async function recordSentDeal(
  message: DealMessage,
  personId: number,
): Promise<ReceivedDeal> {
  return applyDealMessage(message, personId, recordSentMessage);
}

async function applyDealMessage(
  message: DealMessage,
  personId: number,
  rules: typeof receiveDealMessage,
): Promise<ReceivedDeal> {
  let agreedDebtId: number | undefined;
  const received = await db.transaction(
    "rw",
    db.deals,
    db.debts,
    db.favors,
    async (): Promise<ReceivedDeal> => {
      const existing = await db.deals.where("uid").equals(message.dealUid).first();
      const outcome = rules(existing, message);
      switch (outcome.result) {
        case "new": {
          const now = Date.now();
          const dealId = await db.deals.add({
            ...outcome.deal,
            personId,
            createdAt: now,
            updatedAt: now,
          });
          return { ok: true, dealId };
        }
        case "updated": {
          const deal: Deal = { ...existing!, ...outcome.deal };
          // They're talking about it, so they know; or I just said it in Messages.
          const patch = { ...outcome.deal, untold: undefined };
          if (deal.status === "agreed") {
            agreedDebtId = await closeAsAgreed(deal, patch);
          } else {
            await db.deals.update(deal.id!, { ...patch, updatedAt: Date.now() });
          }
          return { ok: true, dealId: deal.id! };
        }
        case "seen":
          return { ok: true, dealId: existing!.id! };
        default:
          return { ok: false, reason: outcome.result };
      }
    },
  );
  if (agreedDebtId !== undefined) await remindAboutDueDate(agreedDebtId);
  return received;
}
