# Tally

A private, on-device tracker for money you've lent to — or borrowed from —
friends. Log personal loans, keep running balances, calculate interest and
payment plans, and (soon) scan receipts to speed up entry.

Built as a **PWA first**, structured to wrap with **Capacitor** for the iOS App
Store and Google Play later.

## Privacy posture (by design)

- **The app never moves money.** It's a ledger, not a payments app.
- **All data stays on your device** (IndexedDB). No accounts, no backend, no
  analytics, no network calls with your data. Backup/restore via JSON export is
  the only way data leaves the phone — and only when *you* export it.
- **Not a lender, not financial advice.** Interest/plan figures are estimates
  you configure yourself.

## Tech stack

- Vite + React + TypeScript
- Dexie.js over IndexedDB (local storage)
- vite-plugin-pwa (installable, offline)
- Vitest (unit tests for the finance math)
- Capacitor (added in the store/"wrap" phase)

Money is stored everywhere as **integer cents**; interest rates are annual
decimals (`0.05` = 5%/yr).

## Develop

```bash
npm install
npm run dev      # http://localhost:5173
npm run test     # finance unit tests
npm run build    # type-check + production build
npm run preview  # serve the production build
```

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
- **Phase 6 — Trips** ✅ group expense splitting ("Mexico Trip"): add a trip,
  add participants (yourself optional), log shared expenses with equal,
  custom, or itemized splits, get minimum-transaction settle-up suggestions,
  and record settlements. Trip receipts and your trip balances fold into the
  normal Home/person views, traceably.
- **Phase 7 — Itemized receipt splitting** ✅ scan (or manually enter) a
  receipt's line items, assign each one to whoever ordered it (shared items
  supported), and tax/tip get fairly prorated across whoever has items. Each
  expense keeps its itemized breakdown for later review, not just the final
  per-person totals.
- **Phase 5 — Capacitor wrap** iOS + Android projects, native plugins, store
  metadata.

Also queued from real-device testing feedback: visible settlement-offset
notes on regular debts, a forgive-debt action with an animation, and richer
profile stats/graphs.

See the project structure under `src/`: `db/` (models + Dexie), `lib/`
(`finance`, `format`, `export`, `platform`, `ocr`, `reminders`, `tripSplit`),
`features/` (people, debts, payments, receipts, reminders, trips, balances,
settings), `pages/`, and `components/`.
