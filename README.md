# Tally

A private, on-device tracker for money you've lent to — or borrowed from —
friends. Log personal loans, keep running balances, calculate interest and
payment plans, split receipts, and haggle over the terms. Friends can agree to a
debt, confirm a payment, or pick their items from a receipt through links you
text each other, with no server in between.

Built as a **PWA first**, structured to wrap with **Capacitor** for the iOS App
Store and Google Play later.

## Privacy posture (by design)

- **The app never moves money.** It's a ledger, not a payments app.
- **All data stays on your device** (IndexedDB). No accounts, no backend, no
  analytics. Data leaves the phone only when *you* send it: a backup you
  export, or a link you text to a friend. The link itself carries the
  details, so anyone who has it can read them.
- **One narrow, opt-in network exception:** the Currency Calculator can fetch
  a live exchange rate, but only when you tap "Fetch today's rate" — never
  automatically or in the background. That request sends nothing but a
  currency pair (e.g. "USD to EUR"); no personal or ledger data ever leaves
  the device. Skip it entirely and type in a rate yourself if you'd rather
  keep the app fully offline.
- **Not a lender, not financial advice.** Interest/plan figures are estimates
  you configure yourself.

## Tech stack

- Vite + React + TypeScript
- Dexie.js over IndexedDB (local storage)
- vite-plugin-pwa (installable, offline)
- Vitest (unit tests, plus two-phone tests over an in-memory database)
- Capacitor (added in the store/"wrap" phase)

Money is stored everywhere as **integer cents**; interest rates are annual
decimals (`0.05` = 5%/yr).

## Develop

```bash
npm install
npm run dev      # http://localhost:5173
npm run test     # unit and two-phone tests
npm run build    # type-check + production build
npm run preview  # serve the production build
```

### Links to friends

A web build links to its own address. For a native build, set the address of a
hosted copy so friends without the app can open links:

```bash
VITE_SHARE_URL=https://example.com npm run build
```

Without it, messages carry a code to paste into the app instead.

## Roadmap

- **Phase 0 — Scaffold** ✅ Vite+React+TS, PWA, Dexie schema, routing, theme,
  first-run disclaimer.
- **Phase 1 — Core ledger** ✅ people, debts, payments, running balances.
- **Phase 2 — Interest + plans** ✅ simple/compound interest, amortization
  schedules (`src/lib/finance.ts`, tested).
- **Phase 3 — Receipts** ✅ camera capture + on-device OCR (ML Kit native / web
  fallback) to pre-fill entries.
- **Phase 4 — Reminders + export** ✅ due-date reminders with an in-app due
  list, opt-in web notifications, and a native-scheduler injection point for
  the Capacitor phase; export/import (JSON).
- **Phase 6 — Groups** ✅ group expense splitting ("Mexico Trip," a roommate
  house fund, anything with more than one person): create a group, add
  participants (yourself optional), log shared expenses with equal, custom,
  or itemized splits, get minimum-transaction settle-up suggestions, and
  record settlements. Group receipts and your group balances fold into the
  normal Home/person views, traceably — including an itemized, expandable
  view of a group's activity right from that person's own profile.
- **Phase 7 — Itemized receipt splitting** ✅ scan (or manually enter) a
  receipt's line items, assign each one to whoever ordered it (shared items
  supported), and tax/tip get fairly prorated across whoever has items. Each
  expense keeps its itemized breakdown for later review, not just the final
  per-person totals.
- **Phase 8 — Forgive debt + profile stats/graphs** ✅ forgive a debt someone
  owes you (with a chain-break animation) and it's grayed out and frozen
  everywhere from then on, dropping out of your live balances while still
  counting toward lifetime stats in its own bucket. Person profiles (and
  Home, portfolio-wide) now show lifetime totals — lent / borrowed / repaid
  / forgiven — plus a balance-over-time trend chart per person.
- **Phase 9 — Groups refinement, currency, layout, icon** ✅ from real-device
  feedback: group expenses are now editable, not just add/delete; a group's
  participant rows link to their own profile; settle-up suggestions accept a
  partial amount instead of only the full suggested payment, and a new
  settlement history list lets you delete a mis-recorded settlement (the
  debt it paid off reopens); individual debts can be logged in a currency
  other than your default without changing it app-wide (balances never
  blend currencies — a person with debts in two currencies shows two
  totals, never one silently-summed number); a new Currency Calculator
  converts between currencies using a rate you fetch on demand or type in
  yourself, and an optional "≈ converted" estimate line appears on top of
  (never instead of) the real per-currency totals once you've used it;
  Home and person profiles got shorter (lifetime stats moved to their own
  page / a collapsed-by-default section) and the whole app got a tighter,
  denser spacing pass; the PWA icon's glyph — previously a few percent off
  center in its own canvas — is now pixel-verified centered.
- **Phase 10 — Deals and sharing** ✅ make an offer, counter it, throw in the
  dishes, and it only becomes a debt once you both agree; on an agreed debt a
  payment clears on both phones after the person who's owed confirms it; split
  a receipt by letting friends tap what they had from a link, no app needed;
  nudges in three tones; one-tap Venmo, Cash App, Apple Cash and Zelle
  shortcuts. Also fixes interest on partly repaid loans.
- **Phase 5 — Capacitor wrap** iOS + Android projects, native plugins, store
  metadata.

Also queued from real-device testing feedback: visible settlement-offset
notes on regular debts.

See the project structure under `src/`: `db/` (models + Dexie), `lib/`
(`finance`, `format`, `export`, `platform`, `ocr`, `reminders`, `tripSplit`,
`stats`, `currency`, `debtMath`, `messages`, `deal`, `split`, `payLinks`,
`nudge`), `features/` (people, debts, payments, receipts, reminders, trips,
deals, splits, identity, stats, balances, settings), `pages/` (including the
Currency Calculator and the standalone Stats page), and `components/`
(including `BalanceChart`, `StatGrid`).
