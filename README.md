# Spitshake

A private, on-device tracker for money you've lent to — or borrowed from —
friends. Log personal loans, keep running balances, calculate interest and
payment plans, split receipts, and haggle over the terms. Friends can agree to a
debt, confirm a payment, or pick their items from a receipt through links you
text each other, or straight through iCloud once they've connected. There's no
server of ours in between.

Runs as a website (PWA) and as an **iPhone app with an iMessage extension**
(`native/`, wrapped with Capacitor).

## Privacy posture (by design)

- **The app never moves money.** It's a ledger, not a payments app.
- **All data stays on your device** (IndexedDB). No accounts, no backend, no
  analytics. The one-time purchase is between you and Apple. Data leaves the
  phone only when *you* send it: a backup you export, or something for a friend.
  A link carries its details, so anyone who has it can read them.
- **Connecting with a friend is opt-in**, one at a time, and both have to say yes.
  After that, what you do on a tab you share goes to them by itself a few seconds
  later, through an iCloud inbox only the two of you can open. Sharing a group works
  the same way: everyone in it says yes first, and only they can see it.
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
- Capacitor 9 plus a few small pieces of Swift (`native/`): a plugin for what the
  web can't do, the iCloud inboxes and groups, the iMessage extension, the widgets,
  and alerts from groups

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

## The iPhone app

Needs a Mac with Xcode 26 and Node 24.

```bash
npm install
npm --prefix native install
npm --prefix native run sync   # builds the web code and copies it in
npm --prefix native run open   # opens Xcode
```

Put your team in `native/ios/App/Local.xcconfig` (git ignores it), with the Team ID
from developer.apple.com > Membership. It signs the app, the iMessage extension,
the widgets and the alerts:

```
DEVELOPMENT_TEAM = ABCDE12345
```

Then choose your phone in Xcode and press Run. Run `sync` again after changing
anything in `src/`.

The name, bundle ID, version and team live in `native/ios/App/Config.xcconfig`.
Settle the bundle ID before the first upload: it can't change afterwards.
[`docs/app-store.md`](docs/app-store.md) walks through App Store Connect, with
every field written out.

To try The Full Shake without paying, run from Xcode: `Unlock.storekit` stands in
for the App Store. Debug > StoreKit > Manage Transactions refunds it.

To try iMessage: run the app once, open a chat in Messages, tap **+**, and pick
the app. The Simulator works for sending, but it's one person, so answering an
offer takes a second phone.

### Links to friends

A web build links to its own address. The iPhone build and the iMessage bubbles
point at a hosted copy of the website, so friends without the app can open them;
its address is `VITE_SHARE_URL` in `.env.native` and `.env.imessage`. Without
one, messages carry a code to paste into the app instead. Opened on an iPhone
that has the app, the page offers to hand the link over (`spitshake://`).

## Free, and The Full Shake

Everything that touches a tab is free: people, debts, payments, deals, receipts,
groups, favors, repeats, reminders, widgets, iMessage, 22 stickers and lifetime
totals.

**The Full Shake** is a one-time purchase that adds four more color sets with
matching app icons, eight more stickers, a chart of your balance over time, and a
hall of fame. Whatever gets added to it later is included.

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
- **Phase 11 — New look, favors, repeats** ✅ the Spitshake design (you're blue,
  they're orange, lime means go); favors as IOUs that aren't money; tabs that
  repeat, like rent or a shared subscription.
- **Phase 5 — iPhone app and iMessage** ✅ built, not yet tried on a real phone:
  offers, counters, handshakes, payments and receipt picks inside a chat; 14
  stickers; the document camera with on-device text recognition; reminders that
  arrive with the app closed; a safety copy of your tabs.
- **Phase 12 — Spitshake** ✅ the new name; buttons that press, sheets that
  drag, rows that swipe; recorded sounds and haptics; 16 sarcastic stickers; The
  Full Shake; links that open the app.
- **Phase 13 — Safer offers and widgets** ✅ an answer from an unfamiliar phone
  asks before it counts; Walk away asks first, and moves can be undone until
  they're sent; bubbles from inside the app; shorter links with a picture; Home
  Screen and Lock Screen widgets.
- **Phase 14 — Connected friends** ✅ built, not yet tried between two real
  phones: one invite, and offers, payments, receipts and nudges go straight to a
  friend's app with an alert that says what it's about; five seconds to undo;
  disconnect, block and report.
- **Phase 15 — Shared groups** ✅ built, not yet tried between real phones: share
  a group and everyone in it adds what they paid for, like a group chat with the
  math done; one tap for a ride, food or a stay; alerts with your part of it; a
  payment counts once the person who's owed says it arrived.
- **Next:** trying it all on real phones, then the App Store listing.

Also queued from real-device testing feedback: visible settlement-offset
notes on regular debts.

See the project structure under `src/`: `db/` (models + Dexie), `lib/`
(`finance`, `format`, `export`, `platform`, `ocr`, `reminders`, `tripSplit`,
`stats`, `currency`, `debtMath`, `messages`, `deal`, `split`, `payLinks`,
`nudge`, `chat`, `mailLine`, `tug`, `feel`, `palettes`, `pan`, `who`, `linkCards`, `board`,
`wire`, `room`, `thread`, `expenseKind`), `features/` (people, debts, payments, receipts,
reminders, trips, deals, splits, favors, repeats, identity, stats, balances,
settings, chat, native, unlock, untold, mail, courier, board), `imessage/` (the screens inside Messages), `pages/`
(including the Currency Calculator and the standalone Stats page), and
`components/` (including `Hero`, `TugBar`, `Modal`, `SwipeRow`, `Segmented`,
`Pages`, `BalanceChart`, `StatGrid`).

## Credits

- Handshake and sticker art adapted from [Twemoji](https://github.com/jdecked/twemoji)
  (CC BY 4.0): recolored, outlined and combined.
- Interface icons from [Phosphor](https://phosphoricons.com) (MIT).
- [Rubik](https://github.com/googlefonts/rubik) typeface (SIL Open Font License).
- Sounds trimmed from public domain (CC0) recordings on
  [Freesound](https://freesound.org), listed in
  [`public/sounds/CREDITS.md`](public/sounds/CREDITS.md).
