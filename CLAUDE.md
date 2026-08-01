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
- **On-device only, with one narrow exception.** No backend, no accounts, no analytics. The only data egress is the user-initiated JSON export in `src/lib/export.ts`, plus one opt-in network call: `src/lib/currency.ts#fetchRate` looks up a live exchange rate, but only when the user taps "Fetch today's rate" in the Currency Calculator — never automatically, never in the background, and it sends nothing but a currency pair. This is the product's privacy posture *and* its liability shield.
- **The app never moves money** — it's a ledger, not a payments app (keeps it clear of money-transmitter regulation). A not-a-lender disclaimer (`src/components/Disclaimer.tsx`) is shown on first run and wherever interest appears.

## Architecture

**Data layer (`src/db/`)** — `models.ts` holds all domain types; `db.ts` defines the Dexie/IndexedDB class (tables: people, debts, payments, receipts, reminders, settings, trips, tripExpenses, tripSettlements) plus `getSettings`/`updateSettings` for the singleton settings row (id 1). Schema changes are additive `version(n)` bumps — see the Trips migration (v2) for the pattern.

**Feature layer (`src/features/`)** — thin api modules per entity (`people`, `debts`, `payments`, `receipts`, `reminders`, `trips`) exposing Dexie mutations plus reactive read hooks built on `dexie-react-hooks`' `useLiveQuery`. `balances.ts` is the money brain: balances are **computed, never stored** — `debtOutstandingCents` = principal + accrued interest − payments; `signedBalanceCents` applies debt direction (+ = they owe me); `usePersonNetCents` / `useOverallSummary` roll these up live, additively folding in trip exposure (see Trips below).

**Pure libs (`src/lib/`)** — `finance.ts` (simple/compound interest + amortization schedules; the most-tested code), `format.ts`, `export.ts` (JSON backup/restore — the only backup mechanism, since data is device-local), `ocr.ts`, `reminders.ts` (due-date/status/recurrence math + native-scheduler injection), `platform.ts`, `tripSplit.ts` (group-expense netting/settlement math, see below), `stats.ts` (lifetime totals + balance-history replay, see Forgive/Stats below).

**UI (`src/pages/` + `src/components/`)** — `Home` (overall + reminders + groups + people, with lifetime stats one tap away), `PersonPage` (a person's debts + add/edit debt + group-balance breakdown, expandable to itemized activity + collapsed-by-default stats/chart), `DebtPage` (breakdown, payments, receipt, payment plan, forgive, edit), `TripsPage` (group list + create — routed at `/groups`), `TripDetailPage` (participants, expenses w/ edit, settle-up w/ partial amounts, settlement history, edit — routed at `/group/:id`), `StatsPage` (`/stats`, portfolio-wide lifetime stats), `CurrencyPage` (`/currency`, the standalone converter), `SettingsPage`. Add/edit forms are `Modal` (bottom-sheet) subcomponents inside each page. `BalanceChart` (SVG trend line) and `StatGrid` (lifetime-totals tiles) are shared components used on both PersonPage and the Stats page. Design tokens + light/dark theme are CSS variables in `src/styles/index.css`.

### Trips (group expense splitting)

A `Debt` is strictly bilateral (`personId` + `direction`, always relative to the device owner). A trip needs debts between *any* two participants — e.g. two friends where neither is the device owner — so Trips are a **parallel, self-contained ledger**, not an extension of `Debt`:

- `ME_ID = 0` (in `db/models.ts`) is a sentinel participant id for the device owner. It's optional — trips work fine without it, as a pure bystander ledger.
- `TripExpense.splits` (`{participantId, amountCents}[]`) is always the source of truth for who owes what; `splitMode` is a UI hint only.
- `src/lib/tripSplit.ts` is pure, unit-tested math: `equalSplit` (remainder-safe even division, built on the internal `distributeCents` helper), `expenseLedgerEntries`/`settlementLedgerEntry` (convert expenses/settlements into directed `LedgerEntry`s — **note the settlement conversion reverses `from`/`to`**, since a payment cancels a debt rather than creating one), `pairwiseNetCents`/`participantNetCents` (positive = owed *to* the reference participant), `simplifyDebts` (greedy minimum-transaction settle-up suggestions, display-only — raw expenses stay the source of truth), and `splitItemizedReceipt` (per-item even split among assignees, then tax/tip prorated by item-subtotal share via largest-remainder apportionment — see below).
- `features/balances.ts` folds `ME_ID`'s trip exposure additively into `useOverallSummary`/`usePersonNetCents`; `usePersonBalanceBreakdown` exposes the split (Direct vs. per-trip) so PersonPage can show it traceably rather than silently merging numbers.
- Receipts attach to a `tripExpenseId` the same reverse-lookup way they attach to a `debtId` (`useReceiptForTripExpense` mirrors `useReceiptForDebt`) — no separate receipt infrastructure.

### Itemized receipt splitting

A `TripExpense`'s `splitMode` can be `"itemized"`, alongside `equal`/`custom`. `TripExpenseSplit[]` (the balance source of truth) is still computed the same way regardless of mode; itemized mode also persists `items`/`taxCents`/`tipCents` on the `TripExpense` (all optional, non-indexed — no Dexie migration needed) purely so the expense can show its line-item breakdown later, not just the final per-person shares.

- `ocr.ts#parseReceiptText` extracts `items`/`taxCents`/`tipCents` alongside the existing merchant/amount/date: any line with exactly one money amount that isn't a summary/payment line (`SUMMARY_KEYWORDS_RE` — subtotal/tax/tip/total/cash/change/card brands/masked numbers) is treated as an item; tax/tip are the first money match on a line containing those keywords. This is fuzzy by nature — every extracted item stays user-editable in the UI, same philosophy as the merchant/amount pre-fill.
- `AddExpenseModal` (`TripDetailPage.tsx`) is where itemized entry lives: an editable item list (description, amount, a chip-list of assignees per item — an item can be shared by more than one person), tax/tip inputs, and a computed total that replaces the manual "Total amount" field in this mode. `ReceiptCapture`'s `onCapture` seeds the item list from OCR only when it's currently empty, so it never clobbers manual edits.
- **This cloud session has no OCR engine registered** (`hasOcrProvider()` is false on web), so `recognizeReceipt` always returns `{}` — the item auto-fill path isn't exercisable in a browser smoke test here, only the parsing function itself (unit-tested) and the manual "+ Add item" path. Not a bug if OCR fields stay empty during dev-session testing.

### Forgive debt + lifetime stats/graphs

`DebtStatus` includes `"forgiven"`, alongside `"open"`/`"settled"` — only meaningful when `direction === "owedToMe"` (you can't forgive a debt you owe someone else; the "Forgive debt" button on `DebtPage` is gated on that plus `status === "open"` and a nonzero balance). `features/debts/api.ts#setDebtStatus` stamps `forgivenAt` when forgiving (and clears the debt's reminders in the same transaction) and clears it on any other status change — reopening a forgiven debt is just the existing "Reopen debt" toggle, no separate "unforgive" action exists. **Forgiven debts freeze**: pass `debt.forgivenAt ?? Date.now()` as the `asOf` argument to `debtOutstandingCents`/`accruedInterestCents` wherever a forgiven debt's amount is displayed, so interest stops accruing against "now". `features/balances.ts`'s live-balance queries skip any debt where `status !== "open"` (not just `"settled"`), so a forgiven debt drops out of Home/Person balances immediately.

`src/lib/stats.ts` is pure lifetime-stats math: `lifetimeTotals(debts, paymentsTotalByDebtId)` (lent/borrowed/repaid across *all* debts regardless of status, plus a forgiven bucket using the same frozen-outstanding calculation as above) and `balanceHistory(entries)` (a net-balance trend series for `BalanceChart`, deliberately excluding interest — a trend line, not a penny-precise replay). **`balanceHistory` buckets every date to the calendar day via `reminders.ts#startOfDay` before comparing** — payment dates only ever carry day-level precision (the date picker has no time-of-day), while `openedAt`/`forgivenAt` are full timestamps, so comparing at millisecond precision can invert same-day ordering and produce a misleading zigzag; this was caught and fixed via a real browser walkthrough, not just unit tests. `features/stats.ts#usePersonStats`/`useOverallStats` wrap it with live Dexie queries, same pattern as `balances.ts`.

The chart (`components/BalanceChart.tsx`) is hand-rolled SVG — no charting library. It follows the dataviz skill's guidance for a "trend vs. baseline" chart: colored by the *current* (last) value's sign to match the summary number above it (a line that crosses zero isn't segment-colored — disproportionate for one small chart), a hairline zero baseline, a ~10% wash fill, and no hover/crosshair layer (deliberately — this is a mobile-first PWA where hover doesn't really exist, and the same values are already readable as plain text via the endpoint label and the stat tiles). `components/StatGrid.tsx` reuses the existing `.summary-split` tile CSS (Home's "Owed to you / You owe" card) rather than inventing new stat-tile styling.

### Groups refinement, multi-currency balances, and the Currency Calculator

Real-device feedback surfaced a batch of Groups (née "Trips" — renamed user-facing-only in Phase 9; internal identifiers/Dexie tables stay `Trip`/`trips` etc. to avoid a store-rename migration) rough edges, fixed together:

- **Editable expenses**: `features/trips/api.ts#updateTripExpense` plus `AddExpenseModal` (`TripDetailPage.tsx`) taking an optional `expense` prop to pre-fill and switch its save path — mirrors the existing `EditDebtModal` pattern.
- **Participant → profile links**: `ParticipantRow` is a `Link` to `/person/:id` for real participants (not `ME_ID`, which has no profile).
- **A person's group activity, itemized, on their own profile**: `features/trips/api.ts#useTripActivityForParticipant` returns the expenses/settlements involving one participant in one trip; `PersonPage.tsx#TripBreakdownRow` expands a shared-trip breakdown row into that list, rather than PersonPage only ever showing a net number.
- **Partial settle-up + reversible settlement history**: `SuggestedSettlementRow` takes an editable amount (clamped to the suggested max) instead of always recording the full suggestion; a new `SettlementHistory` list surfaces every `TripSettlement` with a delete button wired to the previously-unused `deleteTripSettlement` — deleting one is how a settled debt "reopens," since nets are always live-recomputed from what's actually in the tables.

**Multi-currency balances — never blended.** `Debt.currency` was always stored but never actually reached the screen: every page computed its display currency as `settings?.defaultCurrency ?? debt?.currency`, so the app-wide default silently won the instant settings loaded. Fixed to `debt?.currency ?? settings?.defaultCurrency` (record wins). On top of that fix, `features/balances.ts`'s three balance hooks (`usePersonNetCents`, `usePersonBalanceBreakdown`, `useOverallSummary`) now group by currency instead of summing every debt into one number regardless of currency — each returns one `CurrencyNet`/`CurrencySummary` entry per currency actually in play (the app's default currency always included, even at zero), sorted default-first. Callers render the common single-currency case exactly as before and add extra tiles only when a second currency is actually present. `AddDebtModal` (`PersonPage.tsx`) got a currency `<select>` (reusing `SettingsPage`'s `CURRENCIES` list, now exported) so a debt can be logged in a non-default currency without touching Settings. `lib/stats.ts`/`features/stats.ts` deliberately did **not** get the same currency-grouping treatment (would require a multi-series chart) — `statsFor` instead filters to `settings.defaultCurrency` and reports `hasExcludedCurrency` so the UI can disclose the narrowing rather than silently mixing currencies into one wrong number.

**`src/lib/currency.ts`** — pure `convert(cents, rate)`, `estimateInBase(cents, currency, baseCurrency, cache)` (returns `null`, never a guess, when no cached rate covers the pair), and the app's one network call, `fetchRate(base, quote)` (Frankfurter — free, no API key, so nothing to embed/leak in client-side PWA code), plus `formatRateAge`. A fetched or manually-entered rate is cached as `Settings.fxCache` (one pair at a time; additive/unindexed field, no Dexie version bump). `src/pages/CurrencyPage.tsx` (`/currency`, linked from Settings) is the standalone converter; `Home.tsx`/`PersonPage.tsx` separately show an optional "≈ converted total" line — computed via `estimateInBase` from the same cache — only when more than one currency is actually present, always alongside (never instead of) the real per-currency numbers.

### Layout density + PWA icon

Real-device feedback also flagged too much scrolling and an off-center app icon. `Home.tsx`'s lifetime-stats card moved to its own route (`StatsPage.tsx`, `/stats`, linked from the summary card) instead of stacking inline; `PersonPage.tsx`'s Stats card became a collapsed-by-default disclosure. `index.css` tokens (`--gap`, `.card`/`.row` padding) were tightened uniformly rather than redesigning any one page. The PWA icon glyph in `public/icon.svg`/`icon-maskable.svg`/`favicon.svg` was measurably off-center in its own canvas (up to ~5%, source-art asymmetry, not an OS-mask-cropping artifact) — recentered by translating each glyph's true bounding box to the canvas center (maskable's 0.8 safe-zone scale re-applied after centering, not before), then the raster PNGs were regenerated from the corrected SVGs via headless Chromium screenshot (no `rsvg-convert`/ImageMagick/`sharp` available in this environment) and pixel-verified centered by sampling the rendered glyph color's bounding box.

### Gotcha: never write inside a `useLiveQuery` callback

Dexie runs the live-query function in a **read-only** transaction; any `put`/`add`/`update` inside it throws `ReadOnlyError`. This already caused a bug where the first-run screen silently never appeared — and again in Phase 9, when the new currency-grouping code in `balances.ts`/`stats.ts` called `getSettings()` (which self-seeds a default row via `db.settings.put` on first run) from inside a live query, throwing `ReadOnlyError` on `Home` for anyone who hadn't already loaded the app once. Fixed by adding `db.ts#peekSettings()` — a read-only variant that falls back to an in-memory default instead of writing one — and using it everywhere settings are read from inside a `useLiveQuery` callback. `getSettings()` (the writing, self-seeding version) stays reserved for non-live-query contexts, i.e. `ensureSettings()` in `App`'s startup effect. Caught by a real browser walkthrough (a blank `Home` + a `DexieError2`/`ReadOnlyError` in the console on a fresh profile), not by the unit tests, which don't touch Dexie at all — a reminder to always drive a change through the actual app, not just `npm run test`.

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
- Roadmap (see README): Phase 0–4 (core ledger, interest/plans, receipts, reminders) + backup + polish + Phase 6 (Groups) + Phase 7 (itemized receipt splitting) + Phase 8 (forgive debt + profile stats/graphs) + Phase 9 (Groups refinement, multi-currency, layout density, icon) are done. Still queued from real-device testing feedback: settlement-offset notes on regular debts. Phase 5 (Capacitor wrap) needs a Mac + Apple/Google dev accounts, so it can't be built in a cloud session — the `setOcrProvider` / `setReminderScheduler` injection points are where native plugins get wired in when that's possible.
- PWA manifest + service worker are configured in `vite.config.ts` (vite-plugin-pwa); icons live in `public/` (PNG 192/512 + maskable + apple-touch, generated from the SVGs).
