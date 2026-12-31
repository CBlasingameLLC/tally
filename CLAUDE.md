# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Spitshake** (the repo and the database are still called `tally`) — a private, on-device tracker for money lent to / borrowed from friends. A PWA, and the same code wrapped with Capacitor as an iPhone app with an iMessage extension (`native/`). Vite + React + TypeScript; all state lives in the browser's IndexedDB.

## Commands

```bash
npm install
npm run dev            # Vite dev server (http://localhost:5173)
npm run build          # tsc --noEmit (type-check) THEN vite build — both must pass
npm run preview        # serve the production build (used for browser smoke tests)
npm run build:native   # the two builds the iPhone project needs (native/www, and the iMessage page)
npm run test           # Vitest, run once
npm run test:watch     # Vitest, watch mode
npx vitest run tests/finance.test.ts        # a single test file
npx vitest run -t "amortizes"               # tests matching a name
```

There is no linter/formatter configured. CI (`.github/workflows/ci.yml`) runs `npm ci && npm run test && npm run build` on push/PR, plus a macOS job that compiles the iPhone app and iMessage extension and opens the app in a Simulator — keep all of it green.

## Non-negotiable invariants

- **Money is integer cents everywhere** — DB fields (`principalCents`, `amountCents`), `finance.ts`, and `ocr.ts` all operate in cents. Convert to/from human strings ONLY in `src/lib/format.ts` (`formatMoney`, `parseMoneyToCents`). Interest rates are annual decimals (`0.05` = 5%/yr).
- **On-device only. No backend of ours, no accounts, no analytics, no paid services.** Data leaves the phone in exactly four ways: the JSON export (`src/lib/export.ts`), a link or message the user sends themselves (see Sharing without a server), what goes to a friend they've connected with or a group they've shared (see Connected friends and Shared groups), and one opt-in network call, `src/lib/currency.ts#fetchRate`, which sends nothing but a currency pair. The first, second and fourth each take a tap every time. The third takes one yes from each side, then sends by itself, **but only moves on something they share, only to the people sharing it, and only through their own iCloud**. Never add another automatic one, and never send a friend anything that isn't about their tab or a group they're in. (Buying The Full Shake is between the phone and Apple; the app only learns whether it's owned.) This is the product's privacy posture *and* its liability shield.
- **The app never moves money** — it's a ledger, not a payments app (keeps it clear of money-transmitter regulation). A not-a-lender disclaimer (`src/components/Disclaimer.tsx`) is shown on first run and wherever interest appears.

## Architecture

**Data layer (`src/db/`)** — `models.ts` holds all domain types; `db.ts` defines the Dexie/IndexedDB class (tables: people, debts, payments, receipts, reminders, settings, trips, tripExpenses, tripSettlements, tripOut, deals, splits, favors, repeats, mail) plus `getSettings`/`updateSettings` for the singleton settings row (id 1). Schema changes are additive `version(n)` bumps: v2 added trips, v3 backfilled `settledAt` and removed orphaned receipts, v4 added deals and splits, v5 added favors and repeats, v6 added mail, v7 added tripOut and a `uid` for what's in a group. A new table also has to be added to `lib/export.ts`, in the build, the restore and the version number.

**Feature layer (`src/features/`)** — thin api modules per entity (`people`, `debts`, `payments`, `receipts`, `reminders`, `trips`, `deals`, `splits`) exposing Dexie mutations plus reactive read hooks built on `dexie-react-hooks`' `useLiveQuery`. `balances.ts` is the money brain: balances are **computed, never stored**. The per-debt math is pure and lives in `src/lib/debtMath.ts` (see Interest and payments below); `signedBalanceCents` applies debt direction (+ = they owe me); `usePersonNetCents` / `useOverallSummary` roll these up live, additively folding in trip exposure (see Trips below).

**Pure libs (`src/lib/`)** — `finance.ts` (simple/compound interest + amortization schedules; the most-tested code), `format.ts`, `export.ts` (JSON backup/restore — the only backup mechanism, since data is device-local), `ocr.ts`, `reminders.ts` (due-date/status/recurrence math + native-scheduler injection), `platform.ts`, `tripSplit.ts` (group-expense netting/settlement math, see below), `stats.ts` (lifetime totals + balance-history replay, see Forgive/Stats below).

**UI (`src/pages/` + `src/components/`)** — `Home` (overall + reminders + groups + people, with lifetime stats one tap away), `PersonPage` (a person's debts + add/edit debt + group-balance breakdown, expandable to itemized activity + collapsed-by-default stats/chart), `DebtPage` (breakdown, payments, receipt, payment plan, forgive, edit), `TripsPage` (group list + create — routed at `/groups`), `TripDetailPage` (one group as a chat thread, see Shared groups — routed at `/group/:id`), `StatsPage` (`/stats`, portfolio-wide lifetime stats), `CurrencyPage` (`/currency`, the standalone converter), `SettingsPage`. Add/edit forms are `Modal` (bottom-sheet) subcomponents inside each page. `BalanceChart` (SVG trend line) and `StatGrid` (lifetime-totals tiles) are shared components used on both PersonPage and the Stats page. Design tokens + light/dark theme are CSS variables in `src/styles/index.css`.

### The look

One idea carries the design: **one color is always me, another is always them, a third is go** (blue, orange and lime unless a palette says otherwise), and every screen is one flat field of color with a big number on it. `styles/index.css` holds the tokens; `.tone-me` / `.tone-them` / `.tone-ground` / `.tone-go` set the field, `components/Hero.tsx` puts the number on it, and `TugBar` (`lib/tug.ts`) shows who's pulling the balance. Pick a tone by whose money it is, never by good or bad. Anything both people see in the same form (iMessage bubbles, the app icon) has to be lime, since "me" and "them" swap between phones. The handshake lives in `src/assets/{shake,shake-dry,hands}.svg`, adapted from Twemoji (CC BY 4.0; the credit in Settings → About is a license condition).

**Palettes** (`lib/palettes.ts`) swap the `--me` / `--them` / `--go` families and nothing else, so never hard-code those colors; `components/Art.tsx` inlines the handshake SVGs so they follow. `tests/palettes.test.ts` holds every palette to AA contrast. Bubble art, stickers and the Messages screens stay in the classic colors, because two people see them.

### How it feels

- `lib/feel.ts` pairs each sound with a buzz. `startFeel()` listens for clicks on the whole document, so a new button gets a tap without any code; `data-feel="send"` picks another and `data-feel="none"` silences it. Call `feel("paid")` for things that happen after the tap.
- Sounds are recordings in `public/sounds/`, never synthesized (a product decision: no beeps). On iPhone `App/Speaker.swift` plays the same files and respects the silent switch, and `Shared/Buzz.swift` does the haptics. A new `Feel` needs its `.wav`; `tests/native.test.ts` checks.
- `components/Modal.tsx` is every sheet: springs up, drags down to dismiss, and slides away as a clone, so whoever renders it can unmount it at once. Don't add a second exit animation.
- `components/Pages.tsx` moves between pages with view transitions (a CSS slide where they're missing). In-app Back links call `noteBackTap()` so the page slides the right way.
- `components/SwipeRow.tsx` puts actions behind a row. Everything a swipe does must also be reachable by tapping. `components/Segmented.tsx` is the only segmented control.
- `components/Fold.tsx` opens and closes a section in place.
- Anything you can tap has to react while it's held (`:active` in `index.css`).
- `ref={smooth}` (`lib/smooth.ts`) on a list animates rows coming, going and moving.
- Everything honors Reduce Motion (`motionOk()` in code, one block at the end of `index.css`).

### The Full Shake (one-time purchase)

A StoreKit 2 non-consumable. `App/Shop.swift` owns the truth; `features/unlock.ts#useUnlock` is what screens ask. The website can't sell it, so there it says so. Paid: the other palettes and app icons, eight stickers, the balance chart, the hall of fame. **Nothing that records, splits, negotiates or settles a debt may go behind it** (a product decision), and neither may exporting. The product ID is built from the bundle ID in `Config.xcconfig` and repeated in `Unlock.storekit`; a test compares them. The iMessage extension reads `unlocked` from the shared folder.

### Favors and repeats

`features/favors` are IOUs that aren't money ("does the dishes for a week"). They never touch a balance. A perk in an agreed deal becomes one automatically. `features/repeats` are tabs that come back (rent, a shared subscription): `postDueRepeats` runs when the app opens or comes back into view and writes an ordinary `Debt` for each date that has passed, once each.

### Interest and payments

`debtMath.ts#debtOutstandingCents(debt, payments, asOf?)` is the only place a debt's balance is worked out. It needs the **dated payments, not their total**: interest accrues per calendar day on what's actually owed, and each payment clears accrued interest first, then principal. Totalling payments first is a bug (a $1,000 loan repaid in full once showed $100 still owed). `asOf` defaults to today for open debts and to `settledAt`/`forgivenAt` for closed ones, so closed debts stay frozen. `confirmedPayments` drops ones the other person hasn't confirmed. Rates are capped at `format.ts#MAX_ANNUAL_RATE` (36%/yr).

Paying a debt off exactly settles it; deleting that payment reopens it.

### Sharing without a server

Two phones stay in step by **sending each other messages**: in links, in iMessage bubbles, or, once they've connected, through iCloud. There's no server of ours, whichever it is.

- `lib/messages.ts` defines every message (`deal`, `payment`, `close`, `split`, `picks`, and between connected friends `friend` and `nudge`), and packs it into a URL fragment (`#/open/tab2-…`) so a web host never receives it. **`decodeMessage` treats a link as hostile input**: anything malformed returns `null`. Add a field there and you must validate it there. `tab2` swaps common JSON for the one-character codes in `SHORTHAND`; **only ever add to the end of that list**, or phones on different versions can't read each other. `tab1` (no shorthand) still opens.
- `components/ShareSheet.tsx` shows the exact words before they go; `pages/OpenPage.tsx` is where every link lands. **Opening a link must never change data by itself** — only a tap does.
- Links get opened twice, out of order, and by the wrong person. Every `receive*` function has to be safe to repeat, and has to refuse what the sender isn't entitled to say: only the person who's **owed** can confirm a payment or forgive a debt. Check `direction` before calling into `features/payments/shared.ts`.
- **A link opens for whoever taps it**, and links land in group chats. `lib/who.ts#isFrom` decides whether an answer is from the friend it was meant for: their `remoteUid`, or their first name if we've never heard from them. Code that takes something in calls `features/identity.ts#comesFrom`, which also refuses a phone I already know as somebody else. Anyone else gets the "Is Jordan really Gabe?" question (`components/IsItThem.tsx`), on `OpenPage` and inside iMessage, and `receiveDeal` returns `"stranger"` rather than trust the caller. An offer also carries `to`, a first name, for the "Answer as Gabe" button.
- **Doing something and telling them are two steps**, so every move (`Deal`, `Payment`, `Debt`) keeps `untold` until it's sent. `features/untold.ts` finds them for Home's "Not sent yet", `components/TellSheets.tsx` sends them, and `undoDeal` takes a deal move back while nobody's heard. A new kind of move needs all three.
- `lib/linkCards.ts` picks the picture a link shows in Messages. `vite.config.ts` builds one page per picture (`/offer`, `/deal`, `/answer`, `/tab`, `/receipt`, `/connect`), all the same app with different preview tags, because a preview can only come from HTML the server sends. That path is the one thing the host learns.
- `Settings.myUid` identifies this install; `Person.remoteUid` remembers who sent a link (`features/identity.ts`). The matching debt on both phones shares one `Debt.uid`. No `uid` = only I know about it.
- `spitshake://open/<code>` opens the same message in the app; Swift hands the path to `features/native.ts#goTo`, which allows only messages and the screens widgets point at. Anyone can make such a link, so nothing it reaches may act by itself.
- For a friend known to have the app (`Person.hasApp`, learned from `from.app`), `ShareSheet` sends the iMessage bubble from inside the app (`sendBubble`, Apple's compose sheet). Everyone else gets the link.
- `APP_STORE_ID` in `lib/brand.ts` is empty until release. Filling it in turns on `components/GetTheApp.tsx`: iPhone only, after they've answered, once a month at most.
- `lib/shareLink.ts`: on the web the link points at the page's own origin. The iPhone builds have no public address, so `.env.native` and `.env.imessage` set `VITE_SHARE_URL` (the site on Cloudflare, which `wrangler.jsonc` describes); without it, messages carry a code to paste under + → Open a link.

### Connected friends (iCloud)

One invite, and after that messages skip the links. iPhone app only, and optional: everything still works by link, which is also the fallback whenever iCloud isn't there.

- **Inboxes.** Each friend gets a CloudKit zone of mine, shared with them alone (`Person.inbox`), and I write to one of theirs (`Person.outbox`). One zone per friend because anyone let into a zone can read all of it. `App/Mailbox.swift` carries the letters and knows nothing about what's in them; `features/mail.ts` does the thinking. `lib/platform.ts#Mailbox` is the seam between them, and `tests/cloud.ts` is a pretend iCloud that follows the same rules.
- **Connecting.** An invite is a link (never a bubble) holding a one-time iCloud address: it works for whoever opens it first, once. The friend opens an inbox for me and puts its address in mine. If they aren't who I invited (`comesFrom`), nothing they send gets in until I say it's them. Making a one-time address takes iOS 18, so on 16 and 17 the app offers no invite, but can accept one.
- **It's the same messages, and the same `receive*` functions**, so the rules above hold: safe to repeat, and nobody can say what isn't theirs to say. Mail signed by anyone but the friend whose inbox it's in is dropped. **Nobody can put a debt on someone's tab**: a new debt or a split arrives as an offer to shake on.
- **The courier** (`features/courier.ts`) sends whatever is `untold` and meant for a connected friend, five seconds after the tap, or right away when the app is left. `components/OnItsWay.tsx` offers Undo until then. If sending fails, the move stays `untold`, so it's back under "Not sent yet" and goes when there's a connection. Only moves made after `connectedAt` go by themselves.
- **Mail** (`db.mail`, `components/MailCard.tsx`) is what's come in and needs me, or needs seeing. News clears itself once I've been to the page it's about (`seenAt`).
- **Alerts.** iCloud sends them, set up by a subscription on each inbox. The title is *my* name for the friend, so nobody can sign as someone else; the words under it come with the letter (`lib/mailLine.ts`, never a name in it). A tapped alert opens `mail/<id>`.
- Disconnect, Block and Report are in `components/Connect.tsx`. App Review expects them to stay.
- iCloud has a development copy and a production one. TestFlight and the App Store use production, so a change to what a letter holds has to be deployed first (`docs/app-store.md`, step 10).

### Shared groups (iCloud)

A group is private until I share it. Then everyone in it adds what they paid for, and every phone works out the same numbers. Same limits as connected friends: iPhone app only, no server.

- **The room.** One CloudKit zone per group (`trip-<uid>`) in the iCloud of whoever started it. Everything done in it is a letter left there and never changed (`lib/room.ts` has the kinds and the rules, `App/Rooms.swift` carries them). Every phone reads all the letters and gets the same group. An `Entry` alerts people, a `Fact` doesn't.
- **iCloud says who and when**: `creatorUserRecordID` and `creationDate`, never anything inside the letter. The rules: only whoever started it says who's in it; an expense counts at once; changing or removing one is for who added it, who paid, or who started the group; **a payment counts once the person who's owed says so**, or if they haven't joined; the later change wins; people are marked `left`, never dropped.
- **Getting in** is a `trip` message with a one-time key, sent only to connected friends the group's starter put in it. Joining is a tap (`OpenPage.tsx#OpenGroup`), and it asks when somebody in the group might be a friend already on my list. Sharing takes iOS 18, joining doesn't.
- **Going out.** A change is written to `db.tripOut` in the same transaction as the change itself, and leaves after five seconds, with Undo until then (`features/trips/out.ts`). Text is clipped to what `decodeEntry` accepts and checked with it before it goes: a letter the others would throw out makes balances differ between phones.
- **Coming in.** `features/trips/shared.ts#collectRooms`: on open, on an alert, and every 15 seconds while a group's page is on screen.
- `tests/rooms.test.ts` plays several phones on one group, including random runs that check that everyone ends up with the same numbers. Extend it whenever a rule or a letter changes. **Phones on older versions read the same letters**, so a new kind has to be harmless when it's ignored.
- **Alerts** come from iCloud, which can't name anyone. The `Alerts` target (a notification service extension) puts in the group's name, *my* name for whoever did it, and my part, from what `features/trips/brief.ts` leaves in the shared folder. Ones that don't involve me are quiet.
- The page: `components/group/` has the thread, the sheets, the sharing card and the "Got it" cards; `lib/thread.ts` orders it and does the math behind each face; `lib/expenseKind.ts` picks an icon from the words.

### What friends can do together

**Deals** (`lib/deal.ts`, `features/deals`) are negotiations: rounds of terms, whose move it is, then agreed or declined. They touch **no balance** until both sides agree, then become an ordinary `Debt`. An existing debt can be put to the other person (`proposeDebt`) as long as it has no payments yet. Only those carry `terms.startDate`, and every place that spells out terms has to say it: interest may already have been running.

**Payments on an agreed debt** wait: the payer's is saved as `pending` (not counted) until the lender's reply comes back. The app can't see Venmo or a bank, so "it went through" always means the person who's owed said so.

**Splits** (`lib/split.ts`, `features/splits`) are one receipt among friends. A draft holds items and who had them, friends can claim items from a link without installing anything, and posting it writes one debt per friend with its line items. It reuses `tripSplit.ts#splitItemizedReceipt`. Groups stay the tool for many expenses among the same people.

**Paying** (`lib/payLinks.ts`) only opens Venmo, Cash App, Messages, or copies a Zelle contact. Venmo doesn't document its prefilled link, so treat the amount and note as best effort.

The app's name lives in `lib/brand.ts` (the web page title and manifest read it from there); don't hard-code it in UI text. The iPhone project repeats it in `native/ios/App/Config.xcconfig` and `native/capacitor.config.json`, and `tests/native.test.ts` fails if they differ.

### Trips (group expense splitting)

A `Debt` is strictly bilateral (`personId` + `direction`, always relative to the device owner). A trip needs debts between *any* two participants — e.g. two friends where neither is the device owner — so Trips are a **parallel, self-contained ledger**, not an extension of `Debt`:

- `ME_ID = 0` (in `db/models.ts`) is a sentinel participant id for the device owner. It's optional — trips work fine without it, as a pure bystander ledger.
- `TripExpense.splits` (`{participantId, amountCents}[]`) is always the source of truth for who owes what; `splitMode` is a UI hint only.
- `src/lib/tripSplit.ts` is pure, unit-tested math: `equalSplit` (remainder-safe even division, built on the internal `distributeCents` helper), `expenseLedgerEntries`/`settlementLedgerEntry` (convert expenses/settlements into directed `LedgerEntry`s — **note the settlement conversion reverses `from`/`to`**, since a payment cancels a debt rather than creating one), `pairwiseNetCents`/`participantNetCents` (positive = owed *to* the reference participant), `simplifyDebts` (greedy minimum-transaction settle-up suggestions, never stored — raw expenses stay the source of truth; ties break the same way on every phone), and `splitItemizedReceipt` (per-item even split among assignees, then tax/tip prorated by item-subtotal share via largest-remainder apportionment — see below).
- **Who owes whom in a group is always the "To get even" list**, `lib/room.ts#settleUp`: on the group's page, in a friend's balance and on Home. Don't use pairwise nets for it, or a group that's even still shows leftovers between two friends.
- `features/balances.ts` folds `ME_ID`'s trip exposure additively into `useOverallSummary`/`usePersonNetCents`; `usePersonBalanceBreakdown` exposes the split (Direct vs. per-trip) so PersonPage can show it traceably rather than silently merging numbers.
- Receipts attach to a `tripExpenseId` the same reverse-lookup way they attach to a `debtId` (`useReceiptForTripExpense` mirrors `useReceiptForDebt`) — no separate receipt infrastructure.

### Itemized receipt splitting

A `TripExpense`'s `splitMode` can be `"itemized"`, alongside `equal`/`custom`. `TripExpenseSplit[]` (the balance source of truth) is still computed the same way regardless of mode; itemized mode also persists `items`/`taxCents`/`tipCents` on the `TripExpense` (all optional, non-indexed — no Dexie migration needed) purely so the expense can show its line-item breakdown later, not just the final per-person shares.

- `ocr.ts#parseReceiptText` extracts `items`/`taxCents`/`tipCents` alongside the existing merchant/amount/date: any line with exactly one money amount that isn't a summary/payment line (`SUMMARY_KEYWORDS_RE` — subtotal/tax/tip/total/cash/change/card brands/masked numbers) is treated as an item; tax/tip are the first money match on a line containing those keywords. This is fuzzy by nature — every extracted item stays user-editable in the UI, same philosophy as the merchant/amount pre-fill.
- `components/group/ExpenseSheet.tsx` is where itemized entry lives: an editable item list (description, amount, a chip-list of assignees per item — an item can be shared by more than one person), tax/tip inputs, and a computed total that replaces the manual "Total amount" field in this mode. `ReceiptCapture`'s `onCapture` seeds the item list from OCR only when it's currently empty, so it never clobbers manual edits.
- **This cloud session has no OCR engine registered** (`hasOcrProvider()` is false on web), so `recognizeReceipt` always returns `{}` — the item auto-fill path isn't exercisable in a browser smoke test here, only the parsing function itself (unit-tested) and the manual "+ Add item" path. Not a bug if OCR fields stay empty during dev-session testing.

### Forgive debt + lifetime stats/graphs

`DebtStatus` includes `"forgiven"`, alongside `"open"`/`"settled"` — only meaningful when `direction === "owedToMe"` (you can't forgive a debt you owe someone else; the "Forgive debt" button on `DebtPage` is gated on that plus `status === "open"` and a nonzero balance). `features/debts/api.ts#setDebtStatus` stamps `forgivenAt` when forgiving (and clears the debt's reminders in the same transaction) and clears it on any other status change — reopening a forgiven debt is just the existing "Reopen debt" toggle, no separate "unforgive" action exists. **Closed debts freeze** at `settledAt`/`forgivenAt`; `debtMath.ts` handles that, so callers don't pass a date. `features/balances.ts`'s live-balance queries skip any debt where `status !== "open"` (not just `"settled"`), so a forgiven debt drops out of Home/Person balances immediately.

`src/lib/stats.ts` is pure lifetime-stats math: `lifetimeTotals(debts, paymentsByDebtId)` (lent/borrowed/repaid across *all* debts regardless of status, plus a forgiven bucket using the same frozen-outstanding calculation as above) and `balanceHistory(entries)` (a net-balance trend series for `BalanceChart`, deliberately excluding interest — a trend line, not a penny-precise replay). **`balanceHistory` buckets every date to the calendar day via `reminders.ts#startOfDay` before comparing** — payment dates only ever carry day-level precision (the date picker has no time-of-day), while `openedAt`/`forgivenAt` are full timestamps, so comparing at millisecond precision can invert same-day ordering and produce a misleading zigzag; this was caught and fixed via a real browser walkthrough, not just unit tests. `features/stats.ts#usePersonStats`/`useOverallStats` wrap it with live Dexie queries, same pattern as `balances.ts`.

The chart (`components/BalanceChart.tsx`) is hand-rolled SVG — no charting library. It follows the dataviz skill's guidance for a "trend vs. baseline" chart: colored by the *current* (last) value's sign to match the summary number above it (a line that crosses zero isn't segment-colored — disproportionate for one small chart), a hairline zero baseline, a ~10% wash fill, and no hover/crosshair layer (deliberately — this is a mobile-first PWA where hover doesn't really exist, and the same values are already readable as plain text via the endpoint label and the stat tiles). `components/StatGrid.tsx` reuses the existing `.summary-split` tile CSS (Home's "Owed to you / You owe" card) rather than inventing new stat-tile styling.

### Groups refinement, multi-currency balances, and the Currency Calculator

Real-device feedback surfaced a batch of Groups (née "Trips" — renamed user-facing-only in Phase 9; internal identifiers/Dexie tables stay `Trip`/`trips` etc. to avoid a store-rename migration) rough edges, fixed together:

- **Editable expenses**: `features/trips/api.ts#updateTripExpense` plus `ExpenseSheet` taking an optional `expense` prop to pre-fill and switch its save path — mirrors the existing `EditDebtModal` pattern.
- **Participant → profile links**: tapping a face opens `MemberSheet`, which links to `/person/:id` for real participants (not `ME_ID`, which has no profile).
- **A person's group activity, itemized, on their own profile**: `features/trips/api.ts#useTripActivityForParticipant` returns the expenses/settlements involving one participant in one trip; `PersonPage.tsx#TripBreakdownRow` expands a shared-trip breakdown row into that list, rather than PersonPage only ever showing a net number.
- **Partial settle-up + reversible payments**: `SettleSheet` takes an editable amount (clamped to the suggested max) instead of always recording the full suggestion, and every `TripSettlement` is a line in the thread that opens with a Delete — deleting one is how a settled debt "reopens," since nets are always live-recomputed from what's actually in the tables.

**Multi-currency balances — never blended.** `Debt.currency` was always stored but never actually reached the screen: every page computed its display currency as `settings?.defaultCurrency ?? debt?.currency`, so the app-wide default silently won the instant settings loaded. Fixed to `debt?.currency ?? settings?.defaultCurrency` (record wins). On top of that fix, `features/balances.ts`'s three balance hooks (`usePersonNetCents`, `usePersonBalanceBreakdown`, `useOverallSummary`) now group by currency instead of summing every debt into one number regardless of currency — each returns one `CurrencyNet`/`CurrencySummary` entry per currency actually in play (the app's default currency always included, even at zero), sorted default-first. Callers render the common single-currency case exactly as before and add extra tiles only when a second currency is actually present. `AddDebtModal` (`PersonPage.tsx`) got a currency `<select>` (reusing `lib/currency.ts#CURRENCIES`) so a debt can be logged in a non-default currency without touching Settings. `lib/stats.ts`/`features/stats.ts` deliberately did **not** get the same currency-grouping treatment (would require a multi-series chart) — `statsFor` instead filters to `settings.defaultCurrency` and reports `hasExcludedCurrency` so the UI can disclose the narrowing rather than silently mixing currencies into one wrong number.

**`src/lib/currency.ts`** — pure `convert(cents, rate)`, `estimateInBase(cents, currency, baseCurrency, cache)` (returns `null`, never a guess, when no cached rate covers the pair), and the app's one network call, `fetchRate(base, quote)` (Frankfurter — free, no API key, so nothing to embed/leak in client-side PWA code), plus `formatRateAge`. A fetched or manually-entered rate is cached as `Settings.fxCache` (one pair at a time; additive/unindexed field, no Dexie version bump). `src/pages/CurrencyPage.tsx` (`/currency`, linked from Settings) is the standalone converter; `Home.tsx`/`PersonPage.tsx` separately show an optional "≈ converted total" line — computed via `estimateInBase` from the same cache — only when more than one currency is actually present, always alongside (never instead of) the real per-currency numbers.

### Layout density + PWA icon

Real-device feedback also flagged too much scrolling and an off-center app icon. `Home.tsx`'s lifetime-stats card moved to its own route (`StatsPage.tsx`, `/stats`, linked from the summary card) instead of stacking inline; `PersonPage.tsx`'s Stats card became a collapsed-by-default disclosure. `index.css` tokens (`--gap`, `.card`/`.row` padding) were tightened uniformly rather than redesigning any one page. The PWA icon glyph in `public/icon.svg`/`icon-maskable.svg`/`favicon.svg` was measurably off-center in its own canvas (up to ~5%, source-art asymmetry, not an OS-mask-cropping artifact) — recentered by translating each glyph's true bounding box to the canvas center (maskable's 0.8 safe-zone scale re-applied after centering, not before), then the raster PNGs were regenerated from the corrected SVGs via headless Chromium screenshot (no `rsvg-convert`/ImageMagick/`sharp` available in this environment) and pixel-verified centered by sampling the rendered glyph color's bounding box.

### Gotcha: never write inside a `useLiveQuery` callback

Dexie runs the live-query function in a **read-only** transaction; any `put`/`add`/`update` inside it throws `ReadOnlyError`. This already caused a bug where the first-run screen silently never appeared — and again in Phase 9, when the new currency-grouping code in `balances.ts`/`stats.ts` called `getSettings()` (which self-seeds a default row via `db.settings.put` on first run) from inside a live query, throwing `ReadOnlyError` on `Home` for anyone who hadn't already loaded the app once. Fixed by adding `db.ts#peekSettings()` — a read-only variant that falls back to an in-memory default instead of writing one — and using it everywhere settings are read from inside a `useLiveQuery` callback. `getSettings()` (the writing, self-seeding version) stays reserved for non-live-query contexts, i.e. `ensureSettings()` in `App`'s startup effect. Caught by a real browser walkthrough (a blank `Home` + a `DexieError2`/`ReadOnlyError` in the console on a fresh profile), not by the unit tests, which don't touch Dexie at all — a reminder to always drive a change through the actual app, not just `npm run test`.

### The iPhone app

`native/` is its own npm package holding the Capacitor tooling and the committed Xcode project. `npm --prefix native run sync` (Node 24) builds the web code and copies it in. Anything that names or numbers the app is in `Config.xcconfig`; the signing team is in `Local.xcconfig`, which git ignores. The pieces of Swift that matter:

- `App/Mailbox.swift` is the iCloud half of Connected friends, and `App/Rooms.swift` of Shared groups. `Alerts/` finishes alerts from groups.
- `App/PhonePlugin.swift` does what the web can't: text recognition, the document camera, reminders, the share sheet, the status bar, sounds, haptics, the app icon, the purchase, a safety copy of the ledger (iOS can clear a web view's storage), and the shared folder below. Its other half is `src/features/native.ts`, loaded only when `isNativePlatform()`. The method names have to match; `tests/native.test.ts` checks.
- `Messages/MessagesViewController.swift` hosts the iMessage screens and hands bubbles to Messages. Its other half is `src/imessage/host.ts`. `Shared/Bubble.swift` builds a bubble for it and for the app.
- `Widgets/` is the Home Screen and Lock Screen (next section).

### Widgets

A widget can't run the web code, so the app leaves it a finished **board**: `lib/board.ts#makeBoard` works out every amount, sentence, color and tap target, `features/native.ts` writes it to the shared folder whenever something changes, and Swift only lays it out. **Never work out money in Swift.** All of them are free; they wear whichever palette is on.

- `Widgets/Views.swift` has the faces, with nothing about timelines, so `UITests/WidgetTests.swift` can draw each one from `sample-board.json` (written by `tests/board.test.ts -u`; also what the widget gallery shows). `Widgets.swift` says which sizes each comes in.
- Buttons need iOS 17, so on 16 the large tab doesn't flip, and there's no one-friend widget.
- Holding down the app's icon offers the sizes of the first widget in `TabWidgets`, so that one comes in all three.
- Amounts are `privacySensitive` and left off the Lock Screen unless `Settings.lockAmounts` is on.
- A tinted Home Screen keeps only opacity: `Paint.flat` drops the fills so words stay readable.
- A new palette needs a `hands-<id>` image in `Widgets/Assets.xcassets` (a test checks). A new place to tap has to be allowed in `goTo`.

### iMessage

The extension is a separate program: it **can't see the ledger**, and nothing it does can be trusted to have reached the app. So they share a folder (an App Group), and the web code on each side does the thinking (`lib/chat.ts`):

- The app writes a **Snapshot** (who's who, agreed debts, open deals, receipts to send) whenever its data changes. `lib/chat.ts#mixedUpWith` uses the deals to notice an answer from the wrong person.
- The extension writes **ChatEvents**: each message I sent, or acted on. The app plays them back with `features/chat.ts#playChatEvents` when it opens. Playback goes through the same `receive*` functions as links, so it's safe to repeat and refuses what a sender isn't entitled to say.
- The extension never works out a balance. With events still waiting, it says to open the app rather than show an old number.
- Messages gives chats anonymous ids, so I say once who each chat is with (`ChatMemory`).
- `didStartSending` is only called while the extension is open, so a sent bubble can go unrecorded. Tapping my own bubble records it, and accepting their answer rebuilds the offer it answers.
- `Deal.chatMove` is my last move that went out as a bubble, so the app doesn't ask me to send it again. Compare it with `lib/deal.ts#isInChat`; a later move made in the app doesn't match and still needs sending.

Stickers are in `Messages/StickerPad.swift`: Nice (14), Petty (8 free, 8 in The Full Shake).

`src/imessage/` is built by `--mode imessage` into one self-contained HTML file, because an extension has no server and Swift loads it as a string (so no `localStorage`, no secure-context APIs). A bubble's link must stay under 5,000 characters.

### Native features degrade gracefully on web

The web build carries **no** `@capacitor/*` dependency. Native capabilities are feature-detected or injected so the same code runs everywhere:
- `platform.ts` detects Capacitor via `window.Capacitor` rather than importing it.
- `platform.ts#setNativeExtras` — the share sheet, saving a file, the document camera, a haptic, the status bar.
- `ocr.ts` — `recognizeReceipt` calls a provider registered with `setOcrProvider` (Apple's Vision, on iPhone). On web no provider is set, so it returns an empty extraction and the user types values in; the photo is still captured and stored. `parseReceiptText` (the merchant/amount/date parser) is pure and unit-tested regardless of engine.
- `reminders.ts` — same shape for reminders. The in-app due list (Home + DebtPage) works everywhere with no permissions. A native OS scheduler is registered via `setReminderScheduler`; on web there's no scheduler, so `addReminder` just stores the row and the optional Web Notification (opt-in via Settings) fires only while the app is open. Date/status/recurrence math is pure and unit-tested.

When adding a native feature, follow this pattern: keep the web build dependency-free, gate the native path behind detection/injection, and provide a web fallback.

### Routing

`HashRouter` (not BrowserRouter) — chosen so deep links work under static hosting and inside a Capacitor `file://`/localhost webview without server rewrites.

## Verifying changes

Unit tests cover the pure libs. `tests/db.test.ts` runs the feature modules against `fake-indexeddb`, and `tests/twoPhones.test.ts` plays both sides of deals, payments and splits through real encoded links; extend it whenever a message changes. `tests/mail.test.ts` does the same for connected friends, and `tests/rooms.test.ts` for shared groups.

For UI/flow changes, also drive the real app: `npm run preview`, then exercise it in headless Chromium at phone width (390px). For anything shared, use **two browser contexts** as two phones and pass the actual link between them. IndexedDB persists per-origin, so use a fresh browser context for a clean slate.

In the macOS job, the Simulator sometimes stops drawing while the test driver is attached: the recording freezes and a tap seems to do nothing. 46 launches without the driver never did it. Check the recording before hunting for a bug, and re-run. Don't let a test sit idle for minutes (waiting out a timeout for something that usually isn't there): one of the failures came right after such a wait. The job uses an iOS 26.2 Simulator because the pretend App Store doesn't answer on 26.4. Its screenshots are where `docs/app-store/imessage/` comes from.

The iPhone side can be driven in Chromium too: give the page a `window.Capacitor.nativePromise` that answers like `PhonePlugin.swift`, or a `window.webkit.messageHandlers.host` that answers like `MessagesViewController.swift`. That covers everything but the Swift, which only a Mac can run.

## Repo / workflow notes

- Work on a branch; it's reviewed via a draft PR into `main`.
- Roadmap (see README): everything through Phase 15 is built, though connected friends and shared groups (Phases 14 and 15) haven't been tried between real phones. Next: that, then the App Store listing (`docs/app-store.md`). The website stays minimal: answer a link, get pointed at the app. Still queued from real-device testing feedback: settlement-offset notes on regular debts. The Xcode project can be edited from a cloud session but only compiled by the macOS CI job or on the user's Mac.
- PWA manifest + service worker are configured in `vite.config.ts` (vite-plugin-pwa); icons live in `public/` (PNG 192/512 + maskable + apple-touch, generated from the SVGs).
