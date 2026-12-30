// Plays both sides of a deal, a payment, and a split receipt. There's one
// in-memory database, so each "phone" is its saved contents, swapped in for as
// long as it's being used. Links really are encoded and decoded in between.

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db/db";
import { ME_ID } from "../src/db/models";
import { personNets } from "../src/features/balances";
import {
  acceptDeal,
  counterDeal,
  proposeDebt,
  receiveDeal,
  startDeal,
} from "../src/features/deals/api";
import { addDebt, setDebtStatus } from "../src/features/debts/api";
import { findSender, saveMyName } from "../src/features/identity";
import { addPayment } from "../src/features/payments/api";
import {
  acceptPayment,
  addSharedPayment,
  closeMessage,
  findSharedDebt,
  paymentMessage,
  receiveClose,
  receivePaymentReply,
} from "../src/features/payments/shared";
import { addPerson, deletePerson } from "../src/features/people/api";
import {
  createSplit,
  deleteSplit,
  postSplit,
  receivePicks,
  splitMessage,
  toggleSplitParticipant,
  updateSplit,
} from "../src/features/splits/api";
import { outgoingDealMessage } from "../src/lib/deal";
import { buildBackup, restoreBackup } from "../src/lib/export";
import {
  decodeMessage,
  encodeMessage,
  type DealMessage,
  type PaymentMessage,
  type Sender,
  type ShareMessage,
  type SplitMessage,
} from "../src/lib/messages";

const DAY = 86_400_000;

class Phone {
  private saved = "";
  me!: Sender;
  constructor(private owner: string) {}
  async setUp() {
    await db.delete();
    await db.open();
    this.me = await saveMyName(this.owner);
    this.saved = JSON.stringify(await buildBackup());
  }
  async use<T>(work: () => Promise<T>): Promise<T> {
    await restoreBackup(this.saved);
    const result = await work();
    this.saved = JSON.stringify(await buildBackup());
    return result;
  }
}

function text<T extends ShareMessage>(message: T): T {
  const decoded = decodeMessage(encodeMessage(message));
  if (!decoded) throw new Error("the link didn't survive the trip");
  return decoded as T;
}

/** The one friend saved on whichever phone is in use. */
const friend = async () => (await db.people.toArray())[0].id!;
const netWithFriend = async () => personNets(await friend());

let cayl: Phone;
let sam: Phone;

beforeEach(async () => {
  cayl = new Phone("Cayl");
  sam = new Phone("Sam");
  await cayl.setUp();
  await sam.setUp();
});

/** Cayl lends Sam money on terms they haggle over; ids as each phone has them. */
async function makeDeal() {
  let link: DealMessage = await cayl.use(async () => {
    const id = await startDeal({
      personId: await addPerson("Sam"),
      iLend: true,
      terms: {
        amountCents: 6_000,
        currency: "USD",
        description: "  Concert tickets ",
        interestType: "simple",
        interestRate: 0.1,
      },
    });
    return outgoingDealMessage((await db.deals.get(id))!, cayl.me)!;
  });
  link = await sam.use(async () => {
    const received = await receiveDeal(text(link), await addPerson("Cayl"));
    if (!received.ok) throw new Error(received.reason);
    await counterDeal(received.dealId, {
      amountCents: 6_000,
      currency: "USD",
      description: "Concert tickets",
      interestType: "none",
      perk: "buys the next coffee",
      dueDate: Date.now() + 14 * DAY,
    });
    return outgoingDealMessage((await db.deals.get(received.dealId))!, sam.me)!;
  });
  const accepted: DealMessage = await cayl.use(async () => {
    const received = await receiveDeal(text(link), await friend());
    if (!received.ok) throw new Error(received.reason);
    await acceptDeal(received.dealId);
    return outgoingDealMessage((await db.deals.get(received.dealId))!, cayl.me)!;
  });
  await sam.use(async () => receiveDeal(text(accepted), await friend()));
  return { accepted };
}

describe("a deal", () => {
  it("ends as the same debt on both phones, facing opposite ways", async () => {
    await makeDeal();
    const mine = await cayl.use(async () => (await db.debts.toArray())[0]);
    const theirs = await sam.use(async () => (await db.debts.toArray())[0]);
    expect(mine).toMatchObject({ direction: "owedToMe", principalCents: 6_000, perk: "buys the next coffee" });
    expect(theirs).toMatchObject({ direction: "iOwe", principalCents: 6_000, interestType: "none" });
    expect(theirs.uid).toBe(mine.uid);
    expect(theirs.openedAt).toBe(mine.openedAt);
    expect(await cayl.use(netWithFriend)).toEqual([{ currency: "USD", netCents: 6_000 }]);
    expect(await sam.use(netWithFriend)).toEqual([{ currency: "USD", netCents: -6_000 }]);
    // The extra they threw in becomes a favor to tick off, facing the same way.
    const favors = () => db.favors.toArray();
    const perk = { what: "buys the next coffee" };
    expect(await cayl.use(favors)).toMatchObject([{ direction: "owedToMe", ...perk }]);
    expect(await sam.use(favors)).toMatchObject([{ direction: "iOwe", ...perk }]);
  });

  it("remembers who the links came from", async () => {
    await makeDeal();
    expect(await cayl.use(async () => (await findSender(sam.me))?.name)).toBe("Sam");
    expect(await sam.use(async () => (await findSender(cayl.me))?.name)).toBe("Cayl");
  });

  it("sets a reminder for the agreed date, once", async () => {
    const { accepted } = await makeDeal();
    await sam.use(async () => receiveDeal(text(accepted), await friend()));
    expect(await sam.use(() => db.reminders.count())).toBe(1);
  });

  it("makes one debt however many times the link is opened", async () => {
    const { accepted } = await makeDeal();
    await sam.use(async () => {
      const from = await friend();
      await Promise.all([receiveDeal(text(accepted), from), receiveDeal(text(accepted), from)]);
    });
    expect(await sam.use(() => db.debts.count())).toBe(1);
  });

  it("doesn't touch any balance while it's being negotiated", async () => {
    await cayl.use(async () => {
      const id = await addPerson("Sam");
      await startDeal({
        personId: id,
        iLend: true,
        terms: { amountCents: 6_000, currency: "USD", interestType: "none" },
      });
      expect(await personNets(id)).toEqual([{ currency: "USD", netCents: 0 }]);
    });
  });

  it("can bring in a debt that was already written down, keeping its start date", async () => {
    const openedAt = Date.now() - 200 * DAY;
    const link = await cayl.use(async () => {
      const id = await addDebt({
        personId: await addPerson("Sam"),
        direction: "owedToMe",
        principalCents: 100_000,
        currency: "USD",
        openedAt,
        interestType: "simple",
        interestRate: 0.05,
      });
      const dealId = await proposeDebt((await db.debts.get(id))!);
      return outgoingDealMessage((await db.deals.get(dealId))!, cayl.me)!;
    });
    const accepted = await sam.use(async () => {
      const received = await receiveDeal(text(link), await addPerson("Cayl"));
      if (!received.ok) throw new Error(received.reason);
      await acceptDeal(received.dealId);
      return outgoingDealMessage((await db.deals.get(received.dealId))!, sam.me)!;
    });
    await cayl.use(async () => receiveDeal(text(accepted), await friend()));

    expect(await cayl.use(() => db.debts.count())).toBe(1);
    const mine = await cayl.use(netWithFriend);
    const theirs = await sam.use(netWithFriend);
    expect(mine[0].netCents).toBeGreaterThan(100_000);
    expect(theirs[0].netCents).toBe(-mine[0].netCents);
  });
});

describe("paying an agreed debt", () => {
  async function samPays(cents: number) {
    return sam.use(async () => {
      const debt = (await db.debts.toArray())[0];
      const payment = await db.payments.get(
        await addSharedPayment(debt, cents, Date.now(), "Venmo"),
      );
      return paymentMessage(debt, payment!, sam.me, "sent");
    });
  }
  async function caylReplies(sent: PaymentMessage, action: "received" | "unseen") {
    return cayl.use(async () => {
      const debt = (await findSharedDebt(sent.debtUid))!;
      const payment =
        action === "received"
          ? await acceptPayment(debt, text(sent))
          : { uid: sent.paymentUid, debtId: 1, amountCents: sent.amountCents, date: sent.date, createdAt: 0 };
      return paymentMessage(debt, payment, cayl.me, action);
    });
  }
  const samReceives = (reply: PaymentMessage) =>
    sam.use(async () => receivePaymentReply((await findSharedDebt(reply.debtUid))!, text(reply)));

  it("waits for confirmation, then clears on both phones", async () => {
    await makeDeal();
    const sent = await samPays(6_000);
    expect(await sam.use(netWithFriend)).toEqual([{ currency: "USD", netCents: -6_000 }]);

    const reply = await caylReplies(sent, "received");
    await samReceives(reply);
    for (const phone of [cayl, sam]) {
      expect(await phone.use(netWithFriend)).toEqual([{ currency: "USD", netCents: 0 }]);
      expect(await phone.use(async () => (await db.debts.toArray())[0].status)).toBe("settled");
    }
  });

  it("counts a partial payment once, even if both links are opened twice", async () => {
    await makeDeal();
    const sent = await samPays(2_000);
    await caylReplies(sent, "received");
    const reply = await caylReplies(sent, "received");
    await samReceives(reply);
    await samReceives(reply);
    expect(await cayl.use(netWithFriend)).toEqual([{ currency: "USD", netCents: 4_000 }]);
    expect(await sam.use(netWithFriend)).toEqual([{ currency: "USD", netCents: -4_000 }]);
  });

  it("stays on the tab when the other person hasn't seen it", async () => {
    await makeDeal();
    await samReceives(await caylReplies(await samPays(6_000), "unseen"));
    expect(await sam.use(async () => (await db.payments.toArray())[0].status)).toBe("unseen");
    expect(await sam.use(netWithFriend)).toEqual([{ currency: "USD", netCents: -6_000 }]);
  });

  it("carries a payment the lender wrote down first", async () => {
    await makeDeal();
    const reply = await cayl.use(async () => {
      const debt = (await db.debts.toArray())[0];
      const id = await addSharedPayment(debt, 1_500, Date.now());
      return paymentMessage(debt, (await db.payments.get(id))!, cayl.me, "received");
    });
    await samReceives(reply);
    expect(await sam.use(netWithFriend)).toEqual([{ currency: "USD", netCents: -4_500 }]);
  });

  it("forgiving clears both phones", async () => {
    await makeDeal();
    const message = await cayl.use(async () => {
      const { id } = (await db.debts.toArray())[0];
      await setDebtStatus(id!, "forgiven");
      return closeMessage((await db.debts.get(id!))!, cayl.me);
    });
    await sam.use(async () => receiveClose((await findSharedDebt(message.debtUid))!, message));
    expect(await sam.use(netWithFriend)).toEqual([{ currency: "USD", netCents: 0 }]);
  });
});

describe("a split receipt", () => {
  async function tacoNight() {
    return cayl.use(async () => {
      const samId = await addPerson("Sam");
      const splitId = await createSplit("USD");
      await toggleSplitParticipant(splitId, samId);
      await updateSplit(splitId, {
        title: "Taco night",
        items: [
          { id: "queso", description: "Queso", amountCents: 1_000, participantIds: [ME_ID] },
          { id: "tacos", description: "Tacos", amountCents: 1_200, participantIds: [] },
          { id: "salad", description: "Salad", amountCents: 800, participantIds: [ME_ID] },
        ],
        taxCents: 300,
      });
      const split = (await db.splits.get(splitId))!;
      return { splitId, samId, link: splitMessage(split, cayl.me, () => "Sam") };
    });
  }
  const pick = (link: SplitMessage, participantId: number, itemIds: string[]) =>
    text({ kind: "picks" as const, splitUid: link.splitUid, from: sam.me, participantId, itemIds });

  it("takes a friend's picks and puts their share on the tab", async () => {
    const { splitId, samId, link } = await tacoNight();
    expect(text(link).people).toEqual([
      { id: ME_ID, name: "Cayl" },
      { id: samId, name: "Sam" },
    ]);
    const picks = pick(link, samId, ["queso", "tacos"]);
    await cayl.use(async () => {
      await receivePicks(picks);
      await receivePicks(picks);
      await postSplit(splitId);
      await postSplit(splitId);
      const debts = await db.debts.toArray();
      expect(debts).toHaveLength(1);
      // Half the queso and the tacos: $17 of $30, plus 17/30 of $3 tax.
      expect(debts[0]).toMatchObject({
        personId: samId,
        direction: "owedToMe",
        principalCents: 1_870,
        description: "Taco night",
        items: [
          { description: "Queso (1/2)", amountCents: 500 },
          { description: "Tacos", amountCents: 1_200 },
          { description: "Tax and tip", amountCents: 170 },
        ],
      });
    });
  });

  it("only puts my own share on the tab when a friend paid", async () => {
    const { splitId, samId } = await tacoNight();
    await cayl.use(async () => {
      await updateSplit(splitId, (s) => ({
        paidByParticipantId: samId,
        items: s.items.map((i) => (i.id === "tacos" ? { ...i, participantIds: [samId] } : i)),
      }));
      await postSplit(splitId);
      const debts = await db.debts.toArray();
      expect(debts).toHaveLength(1);
      expect(debts[0]).toMatchObject({ personId: samId, direction: "iOwe", principalCents: 1_980 });
    });
  });

  it("won't post with unclaimed items, or take picks from a stranger or after posting", async () => {
    const { splitId, samId, link } = await tacoNight();
    await cayl.use(async () => {
      await expect(postSplit(splitId)).rejects.toThrow("1 item isn't claimed");
      await expect(receivePicks(pick(link, 999, ["tacos"]))).rejects.toThrow("aren't on this receipt");
      await expect(receivePicks(pick(link, ME_ID, ["tacos"]))).rejects.toThrow();
      await receivePicks(pick(link, samId, ["tacos"]));
      await postSplit(splitId);
      await expect(receivePicks(pick(link, samId, ["queso"]))).rejects.toThrow("already split");
    });
  });

  it("protects a posted receipt's people, and deletes cleanly", async () => {
    const { splitId, samId, link } = await tacoNight();
    await cayl.use(async () => {
      await receivePicks(pick(link, samId, ["tacos"]));
      await postSplit(splitId);
      await expect(deletePerson(samId)).rejects.toThrow("Taco night");
      const debt = (await db.debts.toArray())[0];
      await addPayment(debt.id!, 100, Date.now());
      await deleteSplit(splitId);
      expect(await db.debts.count()).toBe(0);
      expect(await db.payments.count()).toBe(0);
      await deletePerson(samId);
      expect(await db.people.count()).toBe(0);
    });
  });
});
