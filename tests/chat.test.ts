// What happens in Messages has to end up on the tab exactly as if it had been
// done in the app: once, in order, and only by people allowed to say it.

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db/db";
import { ME_ID, type DealTerms } from "../src/db/models";
import { personNets } from "../src/features/balances";
import { buildSnapshot, playChatEvents } from "../src/features/chat";
import { acceptDeal, receiveDeal, startDeal } from "../src/features/deals/api";
import { addDebt } from "../src/features/debts/api";
import { saveMyName } from "../src/features/identity";
import { addPerson } from "../src/features/people/api";
import { createSplit, toggleSplitParticipant, updateSplit } from "../src/features/splits/api";
import {
  EMPTY_SNAPSHOT,
  knownDebts,
  knownPerson,
  mixedUpWith,
  type ChatEvent,
  type ChatPerson,
} from "../src/lib/chat";
import { isInChat } from "../src/lib/deal";
import {
  decodeMessage,
  encodeMessage,
  type DealMessage,
  type PaymentMessage,
  type Sender,
  type ShareMessage,
} from "../src/lib/messages";

const me: Sender = { uid: "meeeeee", name: "Cayl" };
const sam: Sender = { uid: "sammmmm", name: "Sam" };
const chat: ChatPerson = { name: "Sam" };
const T = new Date(2026, 5, 1, 12).getTime();
const terms: DealTerms = { amountCents: 6_000, currency: "USD", interestType: "none" };

let n = 0;
const event = (dir: ChatEvent["dir"], message: ShareMessage, person = chat): ChatEvent => ({
  id: `e${n++}`,
  dir,
  code: encodeMessage(message),
  person,
});
const deal = (from: Sender, patch: Partial<DealMessage> = {}): DealMessage => ({
  kind: "deal",
  dealUid: "deal1234",
  from,
  action: "offer",
  round: 1,
  senderLends: from === me,
  terms,
  at: T,
  ...patch,
});
const payment = (from: Sender, patch: Partial<PaymentMessage> = {}): PaymentMessage => ({
  kind: "payment",
  action: "sent",
  paymentUid: "pay12345",
  debtUid: "deal1234",
  from,
  amountCents: 2_000,
  currency: "USD",
  date: T,
  ...patch,
});

beforeEach(async () => {
  await db.delete();
  await db.open();
});

/** Sam asks for $60, I counter with $50, Sam shakes on it. */
const cheaper: DealTerms = { ...terms, amountCents: 5_000 };
const haggle = () => [
  event("in", deal(sam)),
  event("out", deal(me, { round: 2, terms: cheaper, at: T + 1 })),
  event("in", deal(sam, { action: "accept", round: 2, terms: cheaper, at: T + 2 })),
];
const netWithSam = async () => personNets((await db.people.toArray())[0].id!);

describe("playing back a chat", () => {
  it("turns a deal made in Messages into a debt, adding the friend", async () => {
    expect(await playChatEvents(haggle())).toBe(0);
    expect(await db.people.toArray()).toMatchObject([{ name: "Sam", remoteUid: sam.uid }]);
    expect(await netWithSam()).toEqual([{ currency: "USD", netCents: 5_000 }]);
    expect((await db.deals.toArray())[0]).toMatchObject({
      status: "agreed",
      iLend: true,
      rounds: [{ by: "them" }, { by: "me" }],
      closedBy: "them",
    });
  });

  it("changes nothing the second time", async () => {
    const events = haggle();
    await playChatEvents(events);
    expect(await playChatEvents(events)).toBe(0);
    expect(await db.debts.count()).toBe(1);
    expect(await db.people.count()).toBe(1);
  });

  it("records an offer I made there, and my yes to one of theirs", async () => {
    await playChatEvents([event("out", deal(me))]);
    expect((await db.deals.toArray())[0]).toMatchObject({
      status: "theirMove",
      iLend: true,
      rounds: [{ by: "me" }],
    });
    await playChatEvents([
      event("in", deal(sam, { dealUid: "deal9999" })),
      event("out", deal(me, { dealUid: "deal9999", action: "accept", at: T + 1 })),
    ]);
    expect(await netWithSam()).toEqual([{ currency: "USD", netCents: 6_000 }]);
  });

  it("knows which of my moves the chat already carried", async () => {
    await playChatEvents([event("out", deal(me))]);
    const now = async () => (await db.deals.toArray())[0];
    expect(isInChat(await now())).toBe(true);
    await playChatEvents([event("in", deal(sam, { round: 2, terms: cheaper, at: T + 1 }))]);
    expect(isInChat(await now())).toBe(false);
    // Answered in the app, so it still has to be sent.
    await acceptDeal((await now()).id!);
    expect(isInChat(await now())).toBe(false);
  });

  it("takes on the identity I used in Messages, but never swaps an existing one", async () => {
    await playChatEvents([event("out", deal(me))]);
    expect((await buildSnapshot()).me).toEqual(me);
    await playChatEvents([event("out", deal({ uid: "other11", name: "X" }, { dealUid: "deal5555" }))]);
    expect((await buildSnapshot()).me).toEqual(me);
  });

  it("matches the friend by the phone it came from, then by who I said, then by name", async () => {
    const other = await addPerson("Sam");
    const real = await addPerson("Samuel");
    await db.people.update(real, { remoteUid: sam.uid });
    await playChatEvents([event("in", deal(sam), { id: other, name: "Sam" })]);
    expect((await db.deals.toArray())[0].personId).toBe(real);
    await playChatEvents([event("out", deal(me, { dealUid: "deal7777" }), { id: other, name: "?" })]);
    await playChatEvents([event("out", deal(me, { dealUid: "deal8888" }), { name: "sam" })]);
    const deals = await db.deals.where("uid").anyOf("deal7777", "deal8888").toArray();
    expect(deals.map((d) => d.personId)).toEqual([other, other]);
  });

  it("won't take a yes to something I never offered", async () => {
    expect(await playChatEvents([event("in", deal(sam, { action: "accept" }))])).toBe(1);
    expect(await db.debts.count()).toBe(0);
  });

  it("can rebuild my offer from their yes when Messages never said I sent it", async () => {
    const yes = deal(sam, { action: "accept", senderLends: false });
    const rebuilt = deal(me, { at: T + 5 });
    expect(await playChatEvents([event("out", rebuilt), event("in", yes)])).toBe(0);
    expect(await db.debts.toArray()).toMatchObject([{ principalCents: 6_000, direction: "owedToMe" }]);
  });

  it("rebuilding never replaces the offer I really made", async () => {
    await playChatEvents([event("out", deal(me))]);
    const inflated = { ...terms, amountCents: 60_000 };
    const events = [
      event("out", deal(me, { terms: inflated })),
      event("in", deal(sam, { action: "accept", senderLends: false, terms: inflated })),
    ];
    expect(await playChatEvents(events)).toBe(1);
    expect(await db.debts.count()).toBe(0);
    expect(await db.deals.toArray()).toMatchObject([{ status: "theirMove", rounds: [{ terms }] }]);
  });

  it("counts a payment only when the one who's owed says so", async () => {
    await playChatEvents(haggle()); // Sam owes me $50.
    // Sam says it's sent: nothing changes until I say I got it.
    await playChatEvents([event("in", payment(sam))]);
    expect(await netWithSam()).toEqual([{ currency: "USD", netCents: 5_000 }]);
    await playChatEvents([event("out", payment(me, { action: "received" }))]);
    expect(await netWithSam()).toEqual([{ currency: "USD", netCents: 3_000 }]);
    // Sam can't confirm their own payment, or forgive their own debt.
    expect(
      await playChatEvents([
        event("in", payment(sam, { action: "received", paymentUid: "pay99999" })),
        event("in", { kind: "close", debtUid: "deal1234", from: sam, status: "forgiven", at: T }),
      ]),
    ).toBe(2);
    expect(await netWithSam()).toEqual([{ currency: "USD", netCents: 3_000 }]);
  });

  it("holds a payment I made there until they confirm it", async () => {
    await playChatEvents([
      event("in", deal(sam, { senderLends: true })),
      event("out", deal(me, { action: "accept", senderLends: false, at: T + 1 })),
      event("out", payment(me)),
    ]);
    expect(await netWithSam()).toEqual([{ currency: "USD", netCents: -6_000 }]);
    await playChatEvents([event("in", payment(sam, { action: "received" }))]);
    expect(await netWithSam()).toEqual([{ currency: "USD", netCents: -4_000 }]);
  });

  it("skips junk without stopping", async () => {
    const junk: ChatEvent = { id: "x", dir: "in", code: "tab1-nonsense", person: chat };
    expect(await playChatEvents([junk, event("out", deal(me))])).toBe(1);
    expect(await db.deals.count()).toBe(1);
  });
});

describe("a bubble answered by someone else in the group", () => {
  const jordan: Sender = { uid: "jordannn", name: "Jordan" };
  const yes = (from: Sender) => deal(from, { action: "accept", senderLends: false, at: T + 9 });

  it("asks when it can tell, whether the offer came from the app or a bubble", async () => {
    await playChatEvents([event("out", deal(me))]);
    const snapshot = await buildSnapshot();
    const id = (await db.people.toArray())[0].id!;
    const asks = (from: Sender, sender: ChatPerson, waiting: ChatEvent[] = [], snap = snapshot) =>
      mixedUpWith(yes(from), sender, snap, waiting);
    expect(asks(jordan, { name: "Jordan" })).toEqual({ id, name: "Sam" });
    expect(asks(jordan, { name: "Jordan" }, [event("out", deal(me))], EMPTY_SNAPSHOT)).toEqual(chat);
    // Sam's name, or being alone in a chat with Sam, is enough.
    expect(asks(sam, { name: "Sam" })).toBeUndefined();
    expect(asks(jordan, { id, name: "Sam" })).toBeUndefined();
    expect(asks(jordan, { name: "Jordan" }, [], EMPTY_SNAPSHOT)).toBeUndefined();
  });

  it("leaves it off the tab unless I said it was them", async () => {
    await playChatEvents([event("out", deal(me))]);
    expect(await playChatEvents([event("in", yes(jordan), { name: "Jordan" })])).toBe(1);
    expect(await db.debts.count()).toBe(0);
    const id = (await db.people.toArray())[0].id!;
    expect(await playChatEvents([event("in", yes(jordan), { id, name: "Sam" })])).toBe(0);
    expect(await db.debts.count()).toBe(1);
    expect(await db.people.count()).toBe(1);
  });

  it("won't let a stranger say a debt was paid or forgiven", async () => {
    await playChatEvents(haggle());
    expect(await playChatEvents([event("in", payment(jordan), { name: "Jordan" })])).toBe(1);
  });
});

describe("the snapshot", () => {
  it("shares only agreed debts and receipts someone can pick from", async () => {
    await saveMyName("Cayl");
    const id = await addPerson("Sam");
    await addDebt({
      personId: id,
      direction: "owedToMe",
      principalCents: 900,
      currency: "USD",
      openedAt: T,
      interestType: "none",
      description: "my private note",
    });
    await receiveDeal(deal(sam), id);
    const splitId = await createSplit("USD");
    await createSplit("USD"); // nothing on it yet
    await toggleSplitParticipant(splitId, id);
    await updateSplit(splitId, {
      title: "Tacos",
      items: [
        { id: "aaaaa", description: "Queso", amountCents: 700, participantIds: [ME_ID] },
        { id: "bbbbb", description: "", amountCents: 0, participantIds: [] },
      ],
    });

    const snapshot = await buildSnapshot();
    expect(snapshot.debts).toEqual([]);
    expect(JSON.stringify(snapshot)).not.toContain("private note");
    expect(snapshot.people).toMatchObject([{ id, name: "Sam", nets: [{ netCents: 900 }] }]);
    expect(snapshot.receipts).toHaveLength(1);
    expect(decodeMessage(snapshot.receipts[0].code)).toMatchObject({
      kind: "split",
      title: "Tacos",
      items: [{ description: "Queso" }],
    });
    expect(knownPerson(sam, snapshot)).toEqual({ id, name: "Sam" });
  });

  it("knows a deal shaken on in Messages before the app has seen it", async () => {
    const snapshot = await buildSnapshot();
    expect(knownDebts(snapshot, haggle())).toEqual([
      expect.objectContaining({ uid: "deal1234", owedToMe: true, outstandingCents: 5_000 }),
    ]);
    const borrowed = [event("out", deal(me, { action: "accept", senderLends: false }))];
    expect(knownDebts(snapshot, borrowed)[0].owedToMe).toBe(false);
  });

  it("is dropped once the deal is on the app's own list", async () => {
    const personId = await addPerson("Sam");
    await startDeal({ personId, iLend: true, terms });
    await playChatEvents(haggle());
    const snapshot = await buildSnapshot();
    expect(knownDebts(snapshot, haggle())).toHaveLength(1);
  });
});
