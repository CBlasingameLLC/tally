// Domain models for Tally.
//
// Money is ALWAYS stored as an integer number of cents to avoid floating-point
// drift. Interest rates are stored as decimals (0.05 === 5% per year).
// All timestamps are epoch milliseconds (Date.now()).

export type DebtDirection = "owedToMe" | "iOwe";
export type InterestType = "none" | "simple" | "compound";
export type DebtStatus = "open" | "settled";
export type ThemePref = "light" | "dark" | "system";

export interface Person {
  id?: number;
  name: string;
  note?: string;
  createdAt: number;
}

export interface Debt {
  id?: number;
  personId: number;
  direction: DebtDirection;
  principalCents: number;
  currency: string;
  openedAt: number;
  description?: string;
  interestType: InterestType;
  /** Annual rate as a decimal, e.g. 0.05 for 5%/yr. Undefined when interestType === "none". */
  interestRate?: number;
  /** Compounding frequency per year (12 = monthly). Only used for compound interest. */
  compoundPeriodsPerYear?: number;
  status: DebtStatus;
  createdAt: number;
}

export interface Payment {
  id?: number;
  debtId: number;
  amountCents: number;
  date: number;
  note?: string;
  receiptId?: number;
  createdAt: number;
}

export interface Receipt {
  id?: number;
  debtId?: number;
  paymentId?: number;
  imageBlob: Blob;
  ocrText?: string;
  extractedMerchant?: string;
  extractedAmountCents?: number;
  extractedDate?: number;
  createdAt: number;
}

export interface Reminder {
  id?: number;
  debtId: number;
  dueDate: number;
  recurrence?: string;
  notificationId?: number;
  createdAt: number;
}

export interface Settings {
  id?: number;
  theme: ThemePref;
  defaultCurrency: string;
  disclaimerAckAt?: number;
}
