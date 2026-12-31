// The payment handshake for debts both people have agreed to: one says "I sent
// it", the other says "got it", and it only counts once they do. Also carries
// the news when the person owed forgives or settles a debt.

import { db } from "../../db/db";
import type { Debt, Payment } from "../../db/models";
import type { CloseMessage, PaymentMessage, Sender } from "../../lib/messages";
import { newUid } from "../../lib/uid";
import { addPayment, confirmPayment } from "./api";
import { setDebtStatus } from "../debts/api";

/** Record a payment on an agreed debt. One I made waits for them to confirm;
 *  one I received counts right away. Returns the payment's id. */
export async function addSharedPayment(
  debt: Debt,
  amountCents: number,
  date: number,
  note?: string,
): Promise<number> {
  return addPayment(debt.id!, amountCents, date, note, {
    uid: newUid(),
    pending: debt.direction === "iOwe",
    untold: true,
  });
}

/** Catch this phone up on "I sent it" said from iMessage. Safe to repeat. */
export async function recordSentPayment(debt: Debt, message: PaymentMessage): Promise<void> {
  if (await db.payments.where("uid").equals(message.paymentUid).first()) return;
  await addPayment(debt.id!, message.amountCents, message.date, message.note, {
    uid: message.paymentUid,
    pending: true,
  });
}

/** The link that tells the other person about a payment. */
export function paymentMessage(
  debt: Debt,
  payment: Payment,
  me: Sender,
  action: PaymentMessage["action"],
): PaymentMessage {
  return {
    kind: "payment",
    action,
    paymentUid: payment.uid!,
    debtUid: debt.uid!,
    from: me,
    amountCents: payment.amountCents,
    currency: debt.currency,
    date: payment.date,
    note: payment.note?.slice(0, 280),
    description: debt.description?.slice(0, 120),
  };
}

export function closeMessage(debt: Debt, me: Sender): CloseMessage {
  return {
    kind: "close",
    debtUid: debt.uid!,
    from: me,
    status: debt.status === "forgiven" ? "forgiven" : "settled",
    description: debt.description?.slice(0, 120),
    at: debt.forgivenAt ?? debt.settledAt ?? Date.now(),
  };
}

export async function findSharedDebt(debtUid: string): Promise<Debt | undefined> {
  return db.debts.where("uid").equals(debtUid).first();
}

/** The friend confirms (or adds) a payment they've received, or says it hasn't
 *  shown up. Only the person owed can do either. Safe to apply twice. */
export async function receivePaymentReply(
  debt: Debt,
  message: PaymentMessage,
): Promise<void> {
  const existing = await db.payments.where("uid").equals(message.paymentUid).first();
  if (message.action === "unseen") {
    if (existing?.status === "pending") {
      await db.payments.update(existing.id!, { status: "unseen", untold: undefined });
    }
    return;
  }
  if (existing) await confirmPayment(existing.id!);
  else {
    await addPayment(debt.id!, message.amountCents, message.date, message.note, {
      uid: message.paymentUid,
    });
  }
}

/** I'm owed the money and I have it: count their payment. Returns the local
 *  payment so I can send word back; until then it's `untold`. Safe to apply
 *  twice. */
export async function acceptPayment(debt: Debt, message: PaymentMessage): Promise<Payment> {
  const existing = await db.payments.where("uid").equals(message.paymentUid).first();
  const id =
    existing?.id ??
    (await addPayment(debt.id!, message.amountCents, message.date, message.note, {
      uid: message.paymentUid,
      untold: true,
    }));
  return (await db.payments.get(id))!;
}

/** The person I owe has forgiven or settled the debt. */
export async function receiveClose(debt: Debt, message: CloseMessage): Promise<void> {
  if (debt.status === message.status) return;
  await setDebtStatus(debt.id!, message.status);
}
