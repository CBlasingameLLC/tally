import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import { ME_ID, type Debt, type Split, type SplitItem } from "../../db/models";
import type { ExtractedReceipt } from "../../lib/ocr";
import type { PicksMessage, Sender, SplitMessage } from "../../lib/messages";
import { shareBreakdown, splitProblem, splitShares } from "../../lib/split";
import { newUid } from "../../lib/uid";
import { deleteDebts } from "../debts/api";

export const newItemId = () => newUid(5);

export function useSplit(id: number | undefined): Split | undefined {
  return useLiveQuery(() => (id === undefined ? undefined : db.splits.get(id)), [id]);
}

export function useDraftSplits(): Split[] | undefined {
  return useLiveQuery(() =>
    db.splits.where("status").equals("draft").reverse().sortBy("createdAt"),
  );
}

export function useDebtsForSplit(splitId: number | undefined): Debt[] | undefined {
  return useLiveQuery(
    () => (splitId === undefined ? [] : db.debts.where("splitId").equals(splitId).toArray()),
    [splitId],
  );
}

export async function createSplit(currency: string): Promise<number> {
  const now = Date.now();
  return db.splits.add({
    uid: newUid(),
    title: "",
    date: now,
    currency,
    paidByParticipantId: ME_ID,
    participantIds: [ME_ID],
    items: [],
    taxCents: 0,
    tipCents: 0,
    discountCents: 0,
    pickedIds: [],
    status: "draft",
    createdAt: now,
  });
}

export async function updateSplit(
  id: number,
  change: Partial<Split> | ((split: Split) => Partial<Split>),
): Promise<void> {
  await db.transaction("rw", db.splits, async () => {
    const split = await db.splits.get(id);
    if (split?.status !== "draft") return;
    await db.splits.update(id, typeof change === "function" ? change(split) : change);
  });
}

/** Fill a draft in from a scanned receipt, leaving anything already typed. */
export function fromReceipt(split: Split, extracted: ExtractedReceipt): Partial<Split> {
  return {
    title: split.title || extracted.merchant?.slice(0, 120) || "",
    date: extracted.date && extracted.date <= Date.now() ? extracted.date : split.date,
    items:
      split.items.length > 0
        ? split.items
        : (extracted.items ?? []).map((item) => ({
            id: newItemId(),
            description: item.description.slice(0, 120),
            amountCents: item.amountCents,
            participantIds: [],
          })),
    taxCents: split.taxCents || extracted.taxCents || 0,
    tipCents: split.tipCents || extracted.tipCents || 0,
    discountCents: split.discountCents || extracted.discountCents || 0,
  };
}

function withoutParticipant(split: Split, id: number): Partial<Split> {
  return {
    participantIds: split.participantIds.filter((p) => p !== id),
    pickedIds: split.pickedIds.filter((p) => p !== id),
    paidByParticipantId: split.paidByParticipantId === id ? ME_ID : split.paidByParticipantId,
    items: split.items.map((item) => ({
      ...item,
      participantIds: item.participantIds.filter((p) => p !== id),
    })),
  };
}

export async function toggleSplitParticipant(splitId: number, id: number): Promise<void> {
  await updateSplit(splitId, (split) =>
    split.participantIds.includes(id)
      ? withoutParticipant(split, id)
      : { participantIds: [...split.participantIds, id] },
  );
}

export async function removeFromDraftSplits(personId: number): Promise<void> {
  const drafts = await db.splits.where("status").equals("draft").toArray();
  for (const split of drafts) {
    if (split.participantIds.includes(personId)) {
      await updateSplit(split.id!, (s) => withoutParticipant(s, personId));
    }
  }
}

/** Set exactly which items someone is in on. */
function withPicks(items: SplitItem[], participantId: number, itemIds: string[]): SplitItem[] {
  return items.map((item) => {
    const others = item.participantIds.filter((p) => p !== participantId);
    return {
      ...item,
      participantIds: itemIds.includes(item.id) ? [...others, participantId] : others,
    };
  });
}

/** Put everyone's share on their tab. If I paid, each friend owes me theirs;
 *  if a friend paid, I owe them mine (what others owe them is between them). */
export async function postSplit(splitId: number): Promise<void> {
  await db.transaction("rw", db.splits, db.debts, async () => {
    const split = await db.splits.get(splitId);
    if (!split || split.status !== "draft") return;
    const problem = splitProblem(split);
    if (problem) throw new Error(problem);

    const iPaid = split.paidByParticipantId === ME_ID;
    for (const share of splitShares(split)) {
      const isMine = share.participantId === ME_ID;
      if (iPaid === isMine || share.amountCents <= 0) continue;
      await db.debts.add({
        personId: iPaid ? share.participantId : split.paidByParticipantId,
        direction: iPaid ? "owedToMe" : "iOwe",
        principalCents: share.amountCents,
        currency: split.currency,
        openedAt: split.date,
        description: split.title.trim(),
        interestType: "none",
        status: "open",
        splitId,
        items: shareBreakdown(split, share.participantId),
        createdAt: Date.now(),
      });
    }
    await db.splits.update(splitId, { status: "posted" });
  });
}

/** Delete a split, its photo, and the tabs it created. */
export async function deleteSplit(id: number): Promise<void> {
  await deleteDebts(await db.debts.where("splitId").equals(id).primaryKeys());
  await db.transaction("rw", db.splits, db.receipts, async () => {
    await db.receipts.where("splitId").equals(id).delete();
    await db.splits.delete(id);
  });
}

/** The link friends open to pick their own items. */
export function splitMessage(split: Split, me: Sender, nameOf: (id: number) => string): SplitMessage {
  return {
    kind: "split",
    splitUid: split.uid,
    from: me,
    title: split.title.trim().slice(0, 120) || "Receipt",
    currency: split.currency,
    date: split.date,
    items: split.items.map(({ id, description, amountCents }) => ({
      id,
      description: description.trim().slice(0, 120) || "Item",
      amountCents,
    })),
    taxCents: split.taxCents,
    tipCents: split.tipCents,
    discountCents: split.discountCents,
    people: split.participantIds.map((id) => ({
      id,
      name: (id === ME_ID ? me.name : nameOf(id)).slice(0, 60),
    })),
  };
}

/** Apply a friend's picks. Returns the split they belong to, or undefined if
 *  it isn't on this phone; throws if it's too late or they aren't in it. */
export async function receivePicks(message: PicksMessage): Promise<number | undefined> {
  return db.transaction("rw", db.splits, async () => {
    const split = await db.splits.where("uid").equals(message.splitUid).first();
    if (!split) return undefined;
    if (split.status === "posted") {
      throw new Error("This receipt is already split and on everyone's tab.");
    }
    if (message.participantId === ME_ID || !split.participantIds.includes(message.participantId)) {
      throw new Error("They aren't on this receipt anymore. Add them back and try again.");
    }
    await db.splits.update(split.id!, {
      items: withPicks(split.items, message.participantId, message.itemIds),
      pickedIds: [...new Set([...split.pickedIds, message.participantId])],
    });
    return split.id!;
  });
}
