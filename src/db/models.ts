// Domain models.
//
// Money is ALWAYS stored as an integer number of cents to avoid floating-point
// drift. Interest rates are stored as decimals (0.05 === 5% per year).
// All timestamps are epoch milliseconds (Date.now()).

export type DebtDirection = "owedToMe" | "iOwe";
export type InterestType = "none" | "simple" | "compound";
export type DebtStatus = "open" | "settled" | "forgiven";
export type ThemePref = "light" | "dark" | "system";

/** Where someone can be paid. Public usernames and contact details only —
 *  never account or card numbers. */
export interface PayHandles {
  /** Without the @. */
  venmo?: string;
  /** Cash App $cashtag, without the $. */
  cashtag?: string;
  /** Phone or email their Zelle is under, if it isn't `phone`. */
  zelle?: string;
  phone?: string;
}

export interface Person {
  id?: number;
  name: string;
  note?: string;
  handles?: PayHandles;
  /** Their own `Settings.myUid`, learned from the first link they send, so
   *  later links from them are matched up automatically. */
  remoteUid?: string;
  /** The last thing they sent came from the iPhone app, so a bubble will open
   *  for them. */
  hasApp?: boolean;
  /** Being connected (features/mail.ts): what's sent goes straight to their
   *  app. `inbox` is mine, where only they can write. `outbox` is theirs, where
   *  I can; having one is what being connected means. */
  inbox?: string;
  outbox?: string;
  connectedAt?: number;
  /** The link in an invite nobody has taken yet. */
  invite?: string;
  /** Nothing from them is let in, by inbox or by link. */
  blocked?: boolean;
  /** When I last nudged them directly. Once a day is plenty. */
  nudgedAt?: number;
  createdAt: number;
}

/** Something a connected friend sent, until I've seen to it. */
export interface Mail {
  id?: number;
  /** What iCloud calls it, so the same one is never taken in twice. */
  uid: string;
  personId: number;
  /** As it came: see lib/messages.ts. */
  code: string;
  /** Where it ended up, for news that only needs seeing. Without one, it's
   *  waiting for me to do something about it. */
  path?: string;
  at: number;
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
  /** Set once both people have agreed to this debt — the id it goes by on both
   *  phones. Debts without one are just this person's own notes. */
  uid?: string;
  /** Agreed pay-back-by date. */
  dueDate?: number;
  /** Agreed non-cash extra, e.g. "buys the next coffee". */
  perk?: string;
  /** For debts that came from a split receipt: which one, and this person's
   *  share of each item. */
  splitId?: number;
  items?: { description: string; amountCents: number }[];
  /** I closed this agreed debt and haven't sent word yet. */
  untold?: boolean;
  createdAt: number;
}

/** Something owed that isn't money: "one airport ride", "does the dishes for a
 *  week". Kept apart from debts so it never touches a balance. */
export interface Favor {
  id?: number;
  personId: number;
  /** "owedToMe": they owe me this. */
  direction: DebtDirection;
  what: string;
  /** The debt it sweetened, when it was agreed as part of a deal. */
  debtId?: number;
  /** Set once it's been done. */
  doneAt?: number;
  createdAt: number;
}

/** A tab that comes around again: rent, a shared subscription. Each time it's
 *  due it puts an ordinary Debt on the tab. */
export interface Repeat {
  id?: number;
  personId: number;
  direction: DebtDirection;
  amountCents: number;
  currency: string;
  description: string;
  every: "weekly" | "monthly" | "yearly";
  /** Local midnight of the next day it lands on. */
  nextAt: number;
  /** Day of the month it was set up for, so the 31st survives February. */
  anchorDay: number;
  createdAt: number;
}

export interface Payment {
  id?: number;
  debtId: number;
  amountCents: number;
  date: number;
  note?: string;
  receiptId?: number;
  /** The id this payment goes by on both phones, for agreed debts. */
  uid?: string;
  /** "pending": I say I sent it and they haven't confirmed. "unseen": they
   *  looked and don't have it yet. Neither counts toward the balance. Absent
   *  means it counts. */
  status?: "pending" | "unseen";
  /** I wrote this down on an agreed debt and haven't sent word yet. */
  untold?: boolean;
  createdAt: number;
}

export interface Receipt {
  id?: number;
  debtId?: number;
  paymentId?: number;
  tripExpenseId?: number;
  splitId?: number;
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

  // Everything below is for a trip we all share (features/trips/shared.ts).

  /** The same on every phone in it. */
  uid?: string;
  /** Where it lives in iCloud. With an owner after a "|", it's somebody else's
   *  that I joined. Without a room, the trip is only on this phone. */
  room?: string;
  members?: TripMember[];
  /** `mid` of whoever started it. */
  host?: string;
  /** How far into the room I've read. */
  cursor?: string;
  /** When the list of members I have was sent, by iCloud's clock. */
  rosterAt?: number;
  /** What's been taken off, so it can't come back. */
  gone?: string[];
  /** The newest thing I've seen in it. */
  seenAt?: number;
  /** It used to be shared, and this is the copy I got to keep. */
  ended?: "closed" | "left";
}

/** Somebody in a shared trip. */
export interface TripMember {
  /** What everyone's phone calls them here. */
  mid: string;
  /** Who that is on this phone. */
  participantId: number;
  /** As the person who started the trip put it. */
  name: string;
  /** The iCloud account that speaks for them. Without one they're only a name. */
  account?: string;
  /** Their `Settings.myUid`, if whoever started the trip knows it. */
  phone?: string;
  /** By iCloud's clock. From here on, only they can say a payment reached them. */
  joinedAt?: number;
  /** Out of the trip, though what they spent still counts. */
  left?: boolean;

  // Only on the phone of whoever started it.

  /** They're to be let in as soon as we're connected. */
  wanted?: boolean;
  /** Their key to the room, until the invite with it is on its way. */
  invite?: string;
  /** Which of iCloud's guests they are. */
  guest?: string;
  invitedAt?: number;
}

/** Something I did in a shared trip that the others don't know about yet. At
 *  most one for each thing: a second change to it replaces the first. */
export interface TripOut {
  id?: number;
  tripId: number;
  /** The expense or payment it's about, or the trip itself. */
  uid: string;
  kind: "expense" | "paid" | "got" | "gone" | "roster" | "hi";
  /** Names this one change, so sending it twice does nothing. */
  key: string;
  at: number;
  /** How it was before, for Undo. Missing when it's new. */
  before?: { expense: TripExpense } | { paid: TripSettlement };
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
  /** For a shared trip: its name on every phone, the `mid` of who added it, and
   *  when this version of it was sent, by iCloud's clock. */
  uid?: string;
  by?: string;
  sentAt?: number;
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
  /** The same three as on an expense. */
  uid?: string;
  by?: string;
  sentAt?: number;
  /** Whoever was owed has said it reached them. */
  gotAt?: number;
}

// ---------- Deals (negotiating a debt before it exists) ----------
//
// A deal is a back-and-forth over terms between me and one other person. It
// touches no balances until both sides agree, at which point it becomes an
// ordinary Debt with the deal's uid on both phones.

export interface DealTerms {
  amountCents: number;
  currency: string;
  description?: string;
  interestType: InterestType;
  interestRate?: number;
  compoundPeriodsPerYear?: number;
  dueDate?: number;
  /** Something other than money, e.g. "buys the next coffee". */
  perk?: string;
  /** Set when the deal is about a debt that already exists; otherwise the loan
   *  starts the day it's agreed. */
  startDate?: number;
}

export interface DealRound {
  by: "me" | "them";
  terms: DealTerms;
  note?: string;
  at: number;
}

/** "theirMove": waiting on their answer. "myMove": they're waiting on me. */
export type DealStatus = "myMove" | "theirMove" | "agreed" | "declined";

export interface Deal {
  id?: number;
  uid: string;
  personId: number;
  /** True when I'm the one owed money. */
  iLend: boolean;
  status: DealStatus;
  /** Offers so far, oldest first. The last one is on the table. */
  rounds: DealRound[];
  /** Who ended it, once agreed or declined. */
  closedBy?: "me" | "them";
  closedAt?: number;
  /** The debt it became, or the existing debt it's about. */
  debtId?: number;
  /** My last move that went out as a bubble in Messages; see lib/deal.ts. */
  chatMove?: string;
  /** My last move hasn't been sent, so the other person can't know about it.
   *  Until it is, it can be taken back. */
  untold?: boolean;
  createdAt: number;
  updatedAt: number;
}

// ---------- Splits (one receipt, divided by who had what) ----------
//
// A split is a draft until everything on the receipt is claimed. Posting it
// puts each person's share on their tab as a Debt.

export interface SplitItem {
  /** Stable across edits, so a friend's picks still land on the right item. */
  id: string;
  description: string;
  amountCents: number;
  participantIds: number[];
}

export interface Split {
  id?: number;
  uid: string;
  title: string;
  date: number;
  currency: string;
  paidByParticipantId: number;
  /** Person ids, always including ME_ID. */
  participantIds: number[];
  items: SplitItem[];
  taxCents: number;
  tipCents: number;
  discountCents: number;
  /** Participants who have sent their own picks. */
  pickedIds: number[];
  status: "draft" | "posted";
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
  /** This person's own identity in links they send. */
  myUid?: string;
  myName?: string;
  /** Where friends can pay me; included in nudges. */
  myHandles?: PayHandles;
  fxCache?: FxCache;
  /** Missing means on, for both. */
  sounds?: boolean;
  buzzes?: boolean;
  /** One of lib/palettes.ts. Only used with the unlock. */
  palette?: string;
  /** Wear the home screen icon that goes with the palette. */
  matchIcon?: boolean;
  /** Widgets on the Lock Screen say who and what, but amounts only with this. */
  lockAmounts?: boolean;
  /** When I last said "not now" to getting the app from the website. */
  appNotNowAt?: number;
}
