// Math for a split receipt: who owes what, and what that's made of. Pure.

import type { Split, TripExpenseSplit } from "../db/models";
import type { SplitMessage } from "./messages";
import { splitItemizedReceipt } from "./tripSplit";

type Receipt = Pick<Split, "items" | "taxCents" | "tipCents" | "discountCents">;

export function splitTotalCents(
  split: Pick<Split, "taxCents" | "tipCents" | "discountCents"> & {
    items: { amountCents: number }[];
  },
): number {
  return (
    split.items.reduce((sum, item) => sum + item.amountCents, 0) +
    split.taxCents +
    split.tipCents -
    split.discountCents
  );
}

export function splitShares(split: Receipt): TripExpenseSplit[] {
  return splitItemizedReceipt(
    split.items,
    split.taxCents,
    split.tipCents,
    split.discountCents,
  );
}

/** Why a split can't be posted yet, in words — or null when it's ready. */
export function splitProblem(split: Split): string | null {
  if (!split.title.trim()) return "Give it a name, like the restaurant.";
  if (split.participantIds.length < 2) return "Add at least one friend.";
  if (split.items.length === 0) return "Add what was on the receipt.";
  if (split.items.some((item) => item.amountCents <= 0)) return "Every item needs a price.";
  const unclaimed = split.items.filter((item) => item.participantIds.length === 0).length;
  if (unclaimed > 0) {
    return `${unclaimed} item${unclaimed === 1 ? " isn't" : "s aren't"} claimed yet.`;
  }
  if (splitTotalCents(split) <= 0) return "The discount can't be more than the bill.";
  return null;
}

/** One person's share, line by line: their part of each item, then their part
 *  of tax and tip. The lines add up to exactly what they owe. */
export function shareBreakdown(
  split: Receipt,
  participantId: number,
): { description: string; amountCents: number }[] {
  const total =
    splitShares(split).find((s) => s.participantId === participantId)?.amountCents ?? 0;
  const lines = split.items
    .filter((item) => item.participantIds.includes(participantId))
    .map((item) => {
      const n = item.participantIds.length;
      const [mine] = splitItemizedReceipt([item], 0, 0).filter(
        (s) => s.participantId === participantId,
      );
      return {
        description: n > 1 ? `${item.description} (1/${n})` : item.description,
        amountCents: mine?.amountCents ?? 0,
      };
    });
  const extra = total - lines.reduce((sum, line) => sum + line.amountCents, 0);
  if (extra !== 0) {
    lines.push({
      description: split.discountCents ? "Tax, tip and discount" : "Tax and tip",
      amountCents: extra,
    });
  }
  return lines;
}

/** What someone's picks could cost them at most — if nobody shares any of it.
 *  They can't see what others picked, so it's a ceiling, not the final split. */
export function picksCeilingCents(message: SplitMessage, itemIds: string[]): number {
  const itemsTotal = message.items.reduce((sum, item) => sum + item.amountCents, 0);
  if (itemsTotal === 0) return 0;
  const mine = message.items
    .filter((item) => itemIds.includes(item.id))
    .reduce((sum, item) => sum + item.amountCents, 0);
  const extra = message.taxCents + message.tipCents - message.discountCents;
  return Math.max(0, Math.round(mine + (extra * mine) / itemsTotal));
}
