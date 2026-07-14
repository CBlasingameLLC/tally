# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Tally** — a private, on-device tracker for money lent to / borrowed from friends. Built PWA-first and structured to wrap with Capacitor for the iOS App Store / Google Play later. Vite + React + TypeScript; all state lives in the browser's IndexedDB.

## Commands

```bash
npm install
npm run dev            # Vite dev server (http://localhost:5173)
npm run build          # tsc --noEmit (type-check) THEN vite build — both must pass
npm run preview        # serve the production build (used for browser smoke tests)
npm run test           # Vitest, run once
npm run test:watch     # Vitest, watch mode
npx vitest run tests/finance.test.ts        # a single test file
npx vitest run -t "amortizes"               # tests matching a name
```

There is no linter/formatter configured. CI (`.github/workflows/ci.yml`) runs `npm ci && npm run test && npm run build` on push/PR — keep both test and build green.

## Non-negotiable invariants

- **Money is integer cents everywhere** — DB fields (`principalCents`, `amountCents`), `finance.ts`, and `ocr.ts` all operate in cents. Convert to/from human strings ONLY in `src/lib/format.ts` (`formatMoney`, `parseMoneyToCents`). Interest rates are annual decimals (`0.05` = 5%/yr).
- **On-device only.** No backend, no accounts, no analytics, no network calls with user data. This is the product's privacy posture *and* its liability shield. The only data egress is the user-initiated JSON export in `src/lib/export.ts`.
- **The app never moves money** — it's a ledger, not a payments app (keeps it clear of money-transmitter regulation). A not-a-lender disclaimer (`src/components/Disclaimer.tsx`) is shown on first run and wherever interest appears.

## Architecture

**Data layer (`src/db/`)** — `models.ts` holds all domain types; `db.ts` defines the Dexie/IndexedDB class (tables: people, debts, payments, receipts, reminders, settings) plus `getSettings`/`updateSettings` for the singleton settings row (id 1).

**Feature layer (`src/features/`)** — thin api modules per entity (`people`, `debts`, `payments`, `receipts`, `reminders`) exposing Dexie mutations plus reactive read hooks built on `dexie-react-hooks`' `useLiveQuery`. `balances.ts` is the money brain: balances are **computed, never stored** — `debtOutstandingCents` = principal + accrued interest − payments; `signedBalanceCents` applies debt direction (+ = they owe me); `usePersonNetCents` / `useOverallSummary` roll these up live.

**Pure libs (`src/lib/`)** — `finance.ts` (simple/compound interest + amortization schedules; the most-tested code), `format.ts`, `export.ts` (JSON backup/restore — the only backup mechanism, since data is device-local), `ocr.ts`, `reminders.ts` (due-date/status/recurrence math + native-scheduler injection), `platform.ts`.

**UI (`src/pages/` + `src/components/`)** — `Home` (overall + people), `PersonPage` (a person's debts + add/edit debt), `DebtPage` (breakdown, payments, receipt, payment plan, edit), `SettingsPage`. Add/edit forms are `Modal` (bottom-sheet) subcomponents inside each page. Design tokens + light/dark theme are CSS variables in `src/styles/index.css`.

### Gotcha: never write inside a `useLiveQuery` callback

Dexie runs the live-query function in a **read-only** transaction; any `put`/`add`/`update` inside it throws `ReadOnlyError`. This already caused a bug where the first-run screen silently never appeared. Seed/mutate outside live queries — e.g. settings defaults are created via `ensureSettings()` in an `App` startup effect, and the `useSettings` live query is read-only.

### Capacitor-readiness (native features degrade gracefully on web)

The web build carries **no** `@capacitor/*` dependency. Native capabilities are feature-detected or injected so the same code runs everywhere:
- `platform.ts` detects Capacitor via `window.Capacitor` rather than importing it.
- `ocr.ts` — `recognizeReceipt` calls a provider registered with `setOcrProvider` (ML Kit / Vision, wired at the Capacitor phase). On web no provider is set, so it returns an empty extraction and the user types values in; the photo is still captured and stored. `parseReceiptText` (the merchant/amount/date parser) is pure and unit-tested regardless of engine.
- `reminders.ts` — same shape for reminders. The in-app due list (Home + DebtPage) works everywhere with no permissions. A native OS scheduler is registered via `setReminderScheduler` (`@capacitor/local-notifications`, Capacitor phase); on web there's no scheduler, so `addReminder` just stores the row and the optional Web Notification (opt-in via Settings) fires only while the app is open. Date/status/recurrence math is pure and unit-tested.

When adding a native feature, follow this pattern: keep the web build dependency-free, gate the native path behind detection/injection, and provide a web fallback.

### Routing

`HashRouter` (not BrowserRouter) — chosen so deep links work under static hosting and inside a Capacitor `file://`/localhost webview without server rewrites.

## Verifying changes

Unit tests cover `finance.ts` and `ocr.ts`. For UI/flow changes, drive the real app: `npm run preview`, then exercise it in a browser (the repo has used headless Chromium via `playwright-core` pointed at the preview server for smoke tests — add a person → debt → payment → check balances; attach a receipt; edit flows). IndexedDB persists per-origin, so use a fresh browser context for a clean slate.

## Repo / workflow notes

- Active development branch: `claude/debt-tracker-app-plan-867j0i`; work is reviewed via a draft PR into `main`.
- Roadmap (see README): Phase 0–4 (core ledger, interest/plans, receipts, reminders) + backup + polish are done. Next: Phase 5 (Capacitor wrap — needs a Mac + Apple/Google dev accounts, so it can't be built in a cloud session), where the `setOcrProvider` / `setReminderScheduler` injection points get wired to real native plugins.
- PWA manifest + service worker are configured in `vite.config.ts` (vite-plugin-pwa); icons live in `public/` (PNG 192/512 + maskable + apple-touch, generated from the SVGs).
