// Gathers up what the widgets show. See lib/board.ts.

import { db, peekSettings } from "../db/db";
import type { Deal } from "../db/models";
import { makeBoard, tabAbout, type Board, type OpenItem } from "../lib/board";
import { currentTerms } from "../lib/deal";
import { formatDate } from "../lib/format";
import { overallSummary, personNets } from "./balances";
import { unlocked } from "./unlock";

function openDeal(deal: Deal, name: string): OpenItem {
  const terms = currentTerms(deal);
  const mine = deal.status === "myMove";
  const doing = mine
    ? deal.rounds.length > 1
      ? "Countered"
      : deal.iLend
        ? "Wants to borrow"
        : "Can spot you"
    : deal.iLend
      ? "You offered"
      : "You asked";
  return {
    name,
    doing,
    about: terms.description ?? (terms.dueDate ? `back by ${formatDate(terms.dueDate)}` : undefined),
    amountCents: terms.amountCents,
    currency: terms.currency,
    note: mine ? "Your move" : deal.untold ? "Not sent yet" : "No answer yet",
    // Something I never sent is on me, too.
    mine: mine || deal.untold === true,
    path: `deal/${deal.id}`,
    at: deal.updatedAt,
  };
}

/** Safe inside a live query: reads only. */
export async function buildBoard(): Promise<Board> {
  const settings = await peekSettings();
  const [total] = await overallSummary();
  const people = await db.people.orderBy("name").toArray();
  const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? "Someone";

  const friends = await Promise.all(
    people.map(async ({ id, name }) => ({
      id: id!,
      name,
      nets: await personNets(id!),
      about: tabAbout(
        await db.debts.where("personId").equals(id!).toArray(),
        await db.favors.where("personId").equals(id!).toArray(),
      ),
    })),
  );

  const open: OpenItem[] = (
    await db.deals.where("status").anyOf("myMove", "theirMove").toArray()
  ).map((deal) => openDeal(deal, nameOf(deal.personId)));
  for (const payment of await db.payments.filter((p) => p.status !== undefined).toArray()) {
    const debt = await db.debts.get(payment.debtId);
    if (!debt) continue;
    open.push({
      name: nameOf(debt.personId),
      doing: "You paid them",
      about: debt.description,
      amountCents: payment.amountCents,
      currency: debt.currency,
      note: payment.untold
        ? "Not sent yet"
        : payment.status === "unseen"
          ? "They don't see it"
          : "Not confirmed yet",
      mine: payment.untold === true || payment.status === "unseen",
      path: `debt/${debt.id}`,
      at: payment.createdAt,
    });
  }

  return makeBoard({
    net: total.netCents,
    currency: total.currency,
    friends,
    open,
    palette: unlocked() ? settings.palette : undefined,
    lockAmounts: settings.lockAmounts ?? false,
  });
}
