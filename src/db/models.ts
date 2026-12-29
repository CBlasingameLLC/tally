// Domain models for Tally.
//
// Money is ALWAYS stored as an integer number of cents to avoid floating-point
// drift. Interest rates are stored as decimals (0.05 === 5% per year).
// All timestamps are epoch milliseconds (Date.now()).

export type DebtDirection = "owedToMe" | "iOwe";
export type InterestType = "none" | "simple" | "compound";
export type DebtStatus = "open" | "settled" | "forgiven";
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
  /** Set when status becomes "forgiven"; also freezes the displayed/owed
   *  amount so interest stops accruing against "now". */
  forgivenAt?: number;
  /** Set when status becomes "settled"; freezes the amount the same way. */
  settledAt?: number;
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
  tripExpenseId?: number;
  imageBlob: Blob;
  ocrText?: string;
  extractedMerchant?: string;
  extractedAmountCents?: number;
  extractedDate?: number;
  createdAt: number;
}

// ---------- Trips (group expense splitting) ----------
//
// A Debt is strictly bilateral — personId + direction, always relative to the
// implicit "me." A trip needs debts between ANY two participants (e.g. "Bob
// owes Alice for the hotel," where neither is the device owner), which can't
// be represented in Debt. Trips are therefore a parallel, self-contained
// ledger: participants are Person ids plus the reserved ME_ID sentinel, and
// TripExpense.splits records exactly who owes what share of each expense.

/** Sentinel participant id for the device owner. Dexie's ++id starts at 1, so
 *  0 never collides with a real Person id. */
export const ME_ID = 0;

export type TripStatus = "active" | "settled";
export type SplitMode = "equal" | "custom" | "itemized";

export interface Trip {
  id?: number;
  name: string;
  note?: string;
  currency: string;
  /** Person ids, optionally including ME_ID. */
  participantIds: number[];
  status: TripStatus;
  createdAt: number;
}

export interface TripExpenseSplit {
  participantId: number;
  /** This participant's share of the expense, in cents. */
  amountCents: number;
}

export interface TripExpenseItem {
  description: string;
  amountCents: number;
  /** Who shares this item — usually one person, can be more. */
  participantIds: number[];
}

export interface TripExpense {
  id?: number;
  tripId: number;
  description: string;
  totalCents: number;
  paidByParticipantId: number;
  date: number;
  /** UI hint only — `splits` is always the source of truth for balances. */
  splitMode: SplitMode;
  /** Shares sum to totalCents. The payer may also appear here if they
   *  consumed part of their own purchase. */
  splits: TripExpenseSplit[];
  /** Present only for splitMode === "itemized" — kept so the expense can show
   *  its line-item breakdown later, not just the final per-person shares. */
  items?: TripExpenseItem[];
  taxCents?: number;
  tipCents?: number;
  /** Coupons/comps, as a positive amount taken off the bill. */
  discountCents?: number;
  createdAt: number;
}

export interface TripSettlement {
  id?: number;
  tripId: number;
  fromParticipantId: number;
  toParticipantId: number;
  amountCents: number;
  date: number;
  note?: string;
  createdAt: number;
}

export interface Reminder {
  id?: number;
  debtId: number;
  dueDate: number;
  recurrence?: string;
  /** Day of the month a monthly/yearly reminder was set for, so "the 31st"
   *  returns to the 31st after passing through a shorter month. */
  anchorDay?: number;
  notificationId?: number;
  createdAt: number;
}

/** A cached currency-pair rate — fetched on demand (never automatically) or
 *  typed in by hand. Powers the optional "≈ converted" estimate overlay and
 *  the standalone Currency Calculator; never affects the underlying ledger. */
export interface FxCache {
  base: string;
  quote: string;
  rate: number;
  fetchedAt: number;
  manual: boolean;
}

export interface Settings {
  id?: number;
  theme: ThemePref;
  defaultCurrency: string;
  disclaimerAckAt?: number;
  fxCache?: FxCache;
}
