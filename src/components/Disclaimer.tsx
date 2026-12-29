import { APP_NAME } from "../lib/brand";

export const DISCLAIMER_TEXT =
  `${APP_NAME} is a personal record-keeping tool. It is not a lender, does not move ` +
  "money, and does not provide financial, tax, or legal advice. Interest and " +
  "payment-plan figures are estimates you configure yourself. Keep your own " +
  "records for anything that matters.";

/** Inline disclaimer shown wherever interest/plan numbers appear. */
export function DisclaimerNote() {
  return <p className="disclaimer">{DISCLAIMER_TEXT}</p>;
}
