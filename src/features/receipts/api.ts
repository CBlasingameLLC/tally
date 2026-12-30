import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Receipt } from "../../db/models";
import type { ExtractedReceipt } from "../../lib/ocr";

export interface NewReceiptInput {
  debtId?: number;
  paymentId?: number;
  tripExpenseId?: number;
  splitId?: number;
  imageBlob: Blob;
  extracted?: ExtractedReceipt;
}

/** Attach a receipt photo. A debt or expense has one receipt, so attaching a
 *  new one replaces the old. */
export async function addReceipt(input: NewReceiptInput): Promise<number> {
  return db.transaction("rw", db.receipts, async () => {
    if (input.debtId !== undefined) {
      await db.receipts.where("debtId").equals(input.debtId).delete();
    }
    if (input.tripExpenseId !== undefined) {
      await db.receipts.where("tripExpenseId").equals(input.tripExpenseId).delete();
    }
    if (input.splitId !== undefined) {
      await db.receipts.where("splitId").equals(input.splitId).delete();
    }
    return db.receipts.add({
      debtId: input.debtId,
      paymentId: input.paymentId,
      tripExpenseId: input.tripExpenseId,
      splitId: input.splitId,
      imageBlob: input.imageBlob,
      ocrText: input.extracted?.rawText,
      extractedMerchant: input.extracted?.merchant,
      extractedAmountCents: input.extracted?.amountCents,
      extractedDate: input.extracted?.date,
      createdAt: Date.now(),
    });
  });
}

export function useReceiptForDebt(
  debtId: number | undefined,
): Receipt | undefined {
  return useLiveQuery(
    () =>
      debtId === undefined
        ? undefined
        : db.receipts.where("debtId").equals(debtId).first(),
    [debtId],
  );
}

export function useReceiptForTripExpense(
  tripExpenseId: number | undefined,
): Receipt | undefined {
  return useLiveQuery(
    () =>
      tripExpenseId === undefined
        ? undefined
        : db.receipts.where("tripExpenseId").equals(tripExpenseId).first(),
    [tripExpenseId],
  );
}

export function useReceiptForSplit(splitId: number | undefined): Receipt | undefined {
  return useLiveQuery(
    () =>
      splitId === undefined
        ? undefined
        : db.receipts.where("splitId").equals(splitId).first(),
    [splitId],
  );
}

export async function deleteReceipt(id: number): Promise<void> {
  await db.receipts.delete(id);
}

/** Create an object URL for a stored receipt image. Caller revokes it. */
export function receiptObjectUrl(blob: Blob): string {
  return URL.createObjectURL(blob);
}
