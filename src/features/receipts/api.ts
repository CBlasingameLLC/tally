import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../../db/db";
import type { Receipt } from "../../db/models";
import type { ExtractedReceipt } from "../../lib/ocr";

export interface NewReceiptInput {
  debtId?: number;
  paymentId?: number;
  imageBlob: Blob;
  extracted?: ExtractedReceipt;
}

export async function addReceipt(input: NewReceiptInput): Promise<number> {
  return db.receipts.add({
    debtId: input.debtId,
    paymentId: input.paymentId,
    imageBlob: input.imageBlob,
    ocrText: input.extracted?.rawText,
    extractedMerchant: input.extracted?.merchant,
    extractedAmountCents: input.extracted?.amountCents,
    extractedDate: input.extracted?.date,
    createdAt: Date.now(),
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

export async function deleteReceipt(id: number): Promise<void> {
  await db.receipts.delete(id);
}

/** Create an object URL for a stored receipt image. Caller revokes it. */
export function receiptObjectUrl(blob: Blob): string {
  return URL.createObjectURL(blob);
}
