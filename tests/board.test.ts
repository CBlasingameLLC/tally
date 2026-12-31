// What the widgets show. Swift only draws it, so this is where it gets checked.

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db/db";
import { buildBoard } from "../src/features/board";
import { startDeal, receiveDeal, dealTold } from "../src/features/deals/api";
import { addDebt } from "../src/features/debts/api";
import { addPerson } from "../src/features/people/api";
import { ensureSettings, updateSettings } from "../src/features/settings";
import { makeBoard, type FriendTab, type OpenItem } from "../src/lib/board";

const friend = (id: number, name: string, netCents: number, about = ""): FriendTab => ({
  id,
  name,
  about,
  nets: [{ currency: "USD", netCents }],
});
const item = (name: string, amountCents: number, patch: Partial<OpenItem> = {}): OpenItem => ({
  name,
  amountCents,
  currency: "USD",
  doing: "You offered",
  note: "No answer yet",
  mine: false,
  path: "deal/1",
  at: 0,
  ...patch,
});
const sample = {
  net: 54_780,
  currency: "USD",
  friends: [
    friend(1, "Gabe", 50_000, "Car loan"),
    friend(2, "Jess", -3_820, "Groceries"),
    friend(3, "Priya", 0),
    friend(4, "Sam", 6_200, "Concert tickets"),
    friend(5, "Theo", 2_400, "Taco night"),
  ],
  open: [
    item("Gabe", 12_000, { about: "ski pass", at: 1 }),
    item("Priya", 6_000, {
      doing: "Wants to borrow",
      about: "concert tickets",
      note: "Your move",
      mine: true,
    }),
    item("Jess", 4_000, {
      doing: "You paid them",
      about: "groceries",
      note: "Not confirmed yet",
    }),
  ],
  lockAmounts: false,
};

describe("the board", () => {
  it("is what the widget gallery shows, with made-up friends", async () => {
    await expect(`${JSON.stringify(makeBoard(sample), null, 2)}\n`).toMatchFileSnapshot(
      "../native/ios/App/Widgets/sample-board.json",
    );
  });

  it("puts the biggest tabs first, and my move ahead of anything newer", () => {
    const board = makeBoard(sample);
    expect(board.tabs.map((r) => `${r.title} ${r.amount} ${r.note}`)).toEqual([
      "Gabe $500 owes you",
      "Sam $62 owes you",
      "Jess $38.20 you owe",
      "Theo $24 owes you",
    ]);
    expect(board.waiting.map((r) => r.title)).toEqual(["Priya", "Gabe", "Jess"]);
    expect(board.friends).toHaveLength(5);
  });

  it("keeps amounts off the Lock Screen unless they're asked for", () => {
    const { lock } = makeBoard(sample);
    expect(lock).toEqual({
      line: "Friends owe you",
      score: undefined,
      next: "Next: Priya",
      hideAmounts: true,
    });
    expect(makeBoard({ ...sample, lockAmounts: true }).lock).toEqual({
      line: "Friends owe you $547.80",
      score: "+$548",
      next: "Next: Priya, $60",
      hideAmounts: false,
    });
    const deep = makeBoard({ ...sample, net: -123_456, lockAmounts: true });
    expect(deep.lock.score).toBe("−$1.2K");
  });

  it("says so when everything's square", () => {
    const board = makeBoard({ ...sample, net: 0, friends: [], open: [] });
    expect(board.total).toMatchObject({ amount: "All even", lean: "even", share: 0.5 });
    expect(board.lock).toMatchObject({ line: "All even", next: undefined });
  });

  it("wears a palette only if it's one there is", () => {
    expect(makeBoard({ ...sample, palette: "diner" }).colors).toMatchObject({ art: "diner" });
    expect(makeBoard({ ...sample, palette: "nope" }).colors).toMatchObject({ art: "classic" });
  });
});

describe("building it from the ledger", () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    await ensureSettings();
  });

  it("counts debts as tabs and offers as waiting", async () => {
    const sam = await addPerson("Sam");
    const priya = await addPerson("Priya Patel");
    await addDebt({
      personId: sam,
      direction: "owedToMe",
      principalCents: 6_200,
      currency: "USD",
      openedAt: Date.now(),
      interestType: "none",
      description: "Tickets",
    });
    const terms = { amountCents: 2_000, currency: "USD", interestType: "none" as const };
    const mine = await startDeal({ personId: sam, iLend: false, terms });
    await receiveDeal(
      {
        kind: "deal",
        dealUid: "priyasdeal",
        from: { uid: "priyaaa", name: "Priya" },
        action: "offer",
        round: 1,
        senderLends: false,
        terms: { ...terms, description: "Gas" },
        at: Date.now(),
      },
      priya,
    );
    let board = await buildBoard();
    expect(board.total).toMatchObject({ amount: "$62.00", overShort: "They owe you" });
    expect(board.tabs).toMatchObject([{ title: "Sam", detail: "Tickets", path: `person/${sam}` }]);
    const notes = () => Object.fromEntries(board.waiting.map((r) => [r.detail, r.note]));
    expect(notes()).toEqual({
      "Wants to borrow: Gas": "Your move",
      "You asked": "Not sent yet",
    });
    await dealTold(mine);
    board = await buildBoard();
    expect(notes()["You asked"]).toBe("No answer yet");
    expect(board.waiting[0].mine).toBe(true);
  });

  it("only shows amounts on the Lock Screen after the switch is on", async () => {
    expect((await buildBoard()).lock.hideAmounts).toBe(true);
    await updateSettings({ lockAmounts: true });
    expect((await buildBoard()).lock.hideAmounts).toBe(false);
  });
});
