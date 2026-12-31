// Two phones that are connected, over a pretend iCloud. As in twoPhones.test.ts
// there's one database, swapped for whichever phone is being used.

import "fake-indexeddb/auto";
import type { Table } from "dexie";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, getSettings, updateSettings } from "../src/db/db";
import type { Person } from "../src/db/models";
import { personNets } from "../src/features/balances";
import {
  acceptDeal,
  counterDeal,
  declineDeal,
  proposeDebt,
  receiveDeal,
  startDeal,
} from "../src/features/deals/api";
import { addDebt, closeDebt } from "../src/features/debts/api";
import { linkSender, mySender, saveMyName } from "../src/features/identity";
import {
  acceptInvite,
  block,
  collectMail,
  disconnect,
  finishMail,
  inviteMessage,
  isConnected,
  mailPath,
  makeInvite,
  nudgeDirectly,
  nudgedLately,
  pathForAlert,
  seenAt,
  sendTo,
  yesItsThem,
} from "../src/features/mail";
import {
  acceptPayment,
  addSharedPayment,
  findSharedDebt,
  paymentMessage,
} from "../src/features/payments/shared";
import { addPerson, deletePerson } from "../src/features/people/api";
import {
  createSplit,
  splitMessage,
  toggleSplitParticipant,
  updateSplit,
} from "../src/features/splits/api";
import { findUntold, told, untoldMessage } from "../src/features/untold";
import { buildBackup, restoreBackup } from "../src/lib/export";
import { mailLine } from "../src/lib/mailLine";
import {
  decodeMessage,
  encodeMessage,
  type FriendMessage,
  type PaymentMessage,
  type SplitMessage,
} from "../src/lib/messages";
import { setNativeExtras, type NativeExtras } from "../src/lib/platform";
import { Cloud } from "./cloud";

let cloud: Cloud;

class Phone {
  private saved = "";
  constructor(private owner: string) {}
  async setUp() {
    await db.delete();
    await db.open();
    await saveMyName(this.owner);
    this.saved = JSON.stringify(await buildBackup());
    return this;
  }
  async use<T>(work: () => Promise<T>): Promise<T> {
    setNativeExtras({ mail: cloud.as(this.owner) } as unknown as NativeExtras);
    await restoreBackup(this.saved);
    const result = await work();
    this.saved = JSON.stringify(await buildBackup());
    return result;
  }
  /** Open the app: whatever's come in gets taken in. */
  open() {
    return this.use(async () => {
      await collectMail();
      return db.mail.toArray();
    });
  }
}

const person = async (name: string): Promise<Person> =>
  (await db.people.filter((p) => p.name === name).first())!;

/** The only friend, deal, debt or receipt on whichever phone this is. */
const only = async <T>(rows: Table<T, number>): Promise<T> => {
  const [row, ...more] = await rows.toArray();
  expect(more).toEqual([]);
  return row;
};
const net = async () => (await personNets((await only(db.people)).id!))[0].netCents;

/** What the courier does, without the wait. */
async function deliver() {
  const me = mySender(await getSettings())!;
  for (const item of await findUntold()) {
    await sendTo(item.person, untoldMessage(item, me)!);
    await told(item);
  }
}

/** The invite, as a link would carry it. */
async function invite(name: string): Promise<FriendMessage> {
  await makeInvite(await person(name));
  const sent = inviteMessage(await person(name), mySender(await getSettings())!);
  return decodeMessage(encodeMessage(sent)) as FriendMessage;
}

let cayl: Phone;
let gabe: Phone;
let jordan: Phone;

beforeEach(async () => {
  cloud = new Cloud();
  cayl = await new Phone("Cayl").setUp();
  gabe = await new Phone("Gabe").setUp();
  jordan = await new Phone("Jordan").setUp();
  await cayl.use(() => addPerson("Gabe"));
});

async function connected() {
  const message = await cayl.use(() => invite("Gabe"));
  await gabe.use(() => acceptInvite(message, "Cayl", () => addPerson("Cayl")));
  await cayl.open();
  await cayl.use(() => db.mail.clear());
  cloud.alerts = [];
}

describe("connecting", () => {
  it("takes one invite, and then each can reach the other", async () => {
    const message = await cayl.use(() => invite("Gabe"));
    expect(message.to).toBe("Gabe");
    expect(await cayl.use(async () => isConnected(await person("Gabe")))).toBe(false);

    await gabe.use(() => acceptInvite(message, "Cayl", () => addPerson("Cayl")));
    expect(await gabe.use(async () => isConnected(await person("Cayl")))).toBe(true);
    expect(cloud.alerts).toEqual([
      { on: "Cayl", title: "Gabe", body: "Said yes. You two are connected." },
    ]);

    const [news] = await cayl.open();
    expect(news.path).toMatch(/^\/person\/\d+$/);
    await cayl.use(async () => {
      const friend = await person("Gabe");
      expect(isConnected(friend)).toBe(true);
      expect(friend.invite).toBeUndefined();
      expect(friend.hasApp).toBe(true);
    });
  });

  it("asks when somebody else took the invite, and lets nothing in until then", async () => {
    const message = await cayl.use(() => invite("Gabe"));
    await jordan.use(async () => {
      await acceptInvite(message, "Cayl", () => addPerson("Cayl"));
      const { id } = await person("Cayl");
      await startDeal({
        personId: id!,
        iLend: false,
        terms: { amountCents: 50000, currency: "USD", interestType: "none" },
      });
      await deliver();
    });

    const mail = await cayl.open();
    expect(mail).toHaveLength(1);
    expect(mail[0].path).toBeUndefined();
    await cayl.use(async () => {
      expect(await db.deals.count()).toBe(0);
      expect(isConnected(await person("Gabe"))).toBe(false);
      // Not Gabe: the inbox goes, and with it whatever Jordan put there.
      await disconnect((await person("Gabe")).id!);
      expect(await db.mail.count()).toBe(0);
    });
    expect(cloud.inboxesOf("Cayl")).toEqual([]);
    await expect(
      jordan.use(async () => sendTo(await person("Cayl"), message)),
    ).rejects.toThrow("isn't connected anymore");
  });

  it("goes ahead when it was them under another name", async () => {
    const message = await cayl.use(() => invite("Gabe"));
    await jordan.use(async () => {
      await acceptInvite(message, "Cayl", () => addPerson("Cayl"));
      await startDeal({
        personId: (await person("Cayl")).id!,
        iLend: false,
        terms: { amountCents: 500, currency: "USD", interestType: "none" },
      });
      await deliver();
    });
    await cayl.open();
    await cayl.use(async () => {
      await yesItsThem((await db.mail.toArray())[0]);
      await collectMail();
      expect(isConnected(await person("Gabe"))).toBe(true);
      expect(await db.deals.count()).toBe(1);
    });
  });

  it("only works once", async () => {
    const message = await cayl.use(() => invite("Gabe"));
    await gabe.use(() => acceptInvite(message, "Cayl", () => addPerson("Cayl")));
    await jordan.use(async () => {
      await expect(acceptInvite(message, "Cayl", () => addPerson("Cayl"))).rejects.toThrow();
      // Nobody added, nothing left lying around.
      expect(await db.people.count()).toBe(0);
    });
    expect(cloud.inboxesOf("Jordan")).toEqual([]);
  });

  it("can be taken back before anyone answers", async () => {
    const message = await cayl.use(() => invite("Gabe"));
    await cayl.use(async () => disconnect((await person("Gabe")).id!));
    await gabe.use(async () => {
      await expect(acceptInvite(message, "Cayl", () => addPerson("Cayl"))).rejects.toThrow();
    });
  });

  it("keeps an invite already out instead of making another", async () => {
    const first = await cayl.use(() => invite("Gabe"));
    expect((await cayl.use(() => invite("Gabe"))).inbox).toBe(first.inbox);
    expect(cloud.inboxesOf("Cayl")).toHaveLength(1);
  });

  it("only ever hands the phone an iCloud link", () => {
    const with_ = (inbox: string) =>
      decodeMessage(
        encodeMessage({
          kind: "friend",
          action: "invite",
          from: { uid: "abcdefgh", name: "Gabe" },
          inbox,
        }),
      );
    expect(with_("https://www.icloud.com/share/0abc#Tab")).not.toBeNull();
    for (const bad of [
      "http://www.icloud.com/share/0abc",
      "https://www.icloud.com.evil.com/share/0abc",
      "https://evil.com/?www.icloud.com",
      "https://www.icloud.com@evil.com/share",
      "tel:911",
      "",
    ]) {
      expect(with_(bad), bad).toBeNull();
    }
  });
});

describe("connected friends", () => {
  beforeEach(connected);

  const tacos = { amountCents: 2000, currency: "USD", interestType: "none" } as const;

  it("negotiate without a single link", async () => {
    await cayl.use(async () => {
      await startDeal({
        personId: (await only(db.people)).id!,
        iLend: true,
        terms: { ...tacos, description: "concert tickets" },
      });
      await deliver();
      expect(await findUntold()).toEqual([]);
    });
    expect(cloud.alerts.at(-1)).toEqual({
      on: "Gabe",
      title: "Cayl",
      body: "Can spot you $20 for concert tickets. Deal?",
    });

    // The offer is right there as my move, so there's no card about it too.
    expect(await gabe.open()).toEqual([]);
    await gabe.use(async () => {
      const deal = await only(db.deals);
      expect(deal.status).toBe("myMove");
      await counterDeal(deal.id!, { ...tacos, amountCents: 1500, description: "concert tickets" });
      await deliver();
    });
    await cayl.open();
    await cayl.use(async () => {
      await acceptDeal((await only(db.deals)).id!);
      await deliver();
    });
    expect(cloud.alerts.at(-1)!.body).toBe("Shook on it. $15 for concert tickets is on the tab.");

    const [news] = await gabe.open();
    expect(news.path).toMatch(/^\/deal\/\d+$/);
    expect(await gabe.use(net)).toBe(-1500);
    expect(await cayl.use(net)).toBe(1500);
  });

  it("hear about a new debt, but only shaking on it puts it on their tab", async () => {
    await cayl.use(async () => {
      const id = await addDebt({
        personId: (await only(db.people)).id!,
        direction: "owedToMe",
        principalCents: 2000,
        currency: "USD",
        openedAt: Date.now(),
        description: "Tacos",
        interestType: "none",
      });
      await proposeDebt((await db.debts.get(id))!);
      await deliver();
    });
    expect(cloud.alerts.at(-1)).toMatchObject({
      title: "Cayl",
      body: "Added you to Tacos: $20. Shake on it?",
    });
    await gabe.open();
    expect(await gabe.use(net)).toBe(0);
    await gabe.use(async () => acceptDeal((await only(db.deals)).id!));
    expect(await gabe.use(net)).toBe(-2000);
  });

  async function owing(cents = 2000) {
    await cayl.use(async () => {
      await startDeal({ personId: (await only(db.people)).id!, iLend: true, terms: { ...tacos, amountCents: cents } });
      await deliver();
    });
    await gabe.open();
    await gabe.use(async () => {
      await acceptDeal((await only(db.deals)).id!);
      await deliver();
    });
    await cayl.open();
    await cayl.use(() => db.mail.clear());
  }

  it("settle up: a payment counts once the person owed says so", async () => {
    await owing();
    await gabe.use(async () => {
      await addSharedPayment(await only(db.debts), 2000, Date.now(), "Venmo");
      await deliver();
    });
    const [claim] = await cayl.open();
    // Waiting for me: nothing has been taken off yet.
    expect(claim.path).toBeUndefined();
    expect(mailPath(claim)).toBe(`/open/${claim.code}`);
    expect(await cayl.use(net)).toBe(2000);
    await cayl.use(async () => {
      const message = decodeMessage(claim.code) as PaymentMessage;
      await acceptPayment((await findSharedDebt(message.debtUid))!, message);
      await finishMail(claim.code);
      expect(await db.mail.count()).toBe(0);
      await deliver();
    });
    const [news] = await gabe.open();
    expect(news.path).toMatch(/^\/debt\/\d+$/);
    expect(await gabe.use(net)).toBe(0);
  });

  it("can't clear what they owe by saying it's cleared", async () => {
    await owing();
    // Gabe owes. Gabe's phone says "I got the payment" and "I forgive this".
    await gabe.use(async () => {
      const debt = await only(db.debts);
      const me = mySender(await getSettings())!;
      const cayls = await person("Cayl");
      const payment = { debtId: debt.id!, uid: "pretend123", amountCents: 2000, date: Date.now(), createdAt: 0 };
      await sendTo(cayls, paymentMessage(debt, payment, me, "received"));
      await sendTo(cayls, {
        kind: "close",
        debtUid: debt.uid!,
        from: me,
        status: "forgiven",
        at: Date.now(),
      });
    });
    await cayl.open();
    expect(await cayl.use(net)).toBe(2000);
  });

  it("can't speak for anyone else", async () => {
    // Cayl has an open offer with Zoe, and Gabe knows Zoe's id from a group chat.
    const zoe = { uid: "zoezoezoezoe", name: "Zoe" };
    const offer = await cayl.use(async () => {
      const id = await addPerson("Zoe");
      const dealId = await startDeal({ personId: id, iLend: true, terms: tacos });
      return (await db.deals.get(dealId))!;
    });
    const answer = {
      kind: "deal" as const,
      action: "accept" as const,
      dealUid: offer.uid,
      round: 1,
      senderLends: false,
      terms: offer.rounds[0].terms,
      at: Date.now(),
    };
    const gabes = await gabe.use(async () => {
      const me = mySender(await getSettings())!;
      const cayls = await person("Cayl");
      await sendTo(cayls, { ...answer, from: zoe });
      await sendTo(cayls, { ...answer, from: { ...me, name: "Zoe" } });
      return me.uid;
    });
    const byHand = await cayl.use(async () => {
      await collectMail();
      // Opened by hand, it's still not Zoe, though nothing's been heard from her.
      const pretending = { ...answer, from: { uid: gabes, name: "Zoe" } };
      return receiveDeal(pretending, offer.personId);
    });
    expect(byHand).toEqual({ ok: false, reason: "stranger" });
    await cayl.use(async () => linkSender((await person("Zoe")).id!, zoe));
    await cayl.open();
    await cayl.use(async () => {
      expect((await db.deals.get(offer.id!))!.status).toBe("theirMove");
      expect(await db.debts.count()).toBe(0);
      expect((await person("Zoe")).remoteUid).toBe(zoe.uid);
    });
  });

  it("forgive, and it clears on both phones", async () => {
    await owing();
    await cayl.use(async () => {
      await closeDebt((await only(db.debts)).id!, "forgiven");
      await deliver();
    });
    expect(cloud.alerts.at(-1)!.body).toBe("Forgave what you owed. You're off the hook.");
    await gabe.open();
    expect(await gabe.use(net)).toBe(0);
  });

  it("pick their own off a receipt", async () => {
    await cayl.use(async () => {
      const id = await createSplit("USD");
      await toggleSplitParticipant(id, (await only(db.people)).id!);
      await updateSplit(id, {
        title: "Taco Night",
        items: [{ id: "abcde", description: "Tacos", amountCents: 900, participantIds: [] }],
      });
      await sendTo(
        await person("Gabe"),
        splitMessage((await db.splits.get(id))!, mySender(await getSettings())!, () => "Gabe"),
      );
    });
    const onCayls = await cayl.use(async () => (await only(db.people)).id!);
    const [ask] = await gabe.open();
    expect(ask.path).toBeUndefined();
    await gabe.use(async () => {
      const { splitUid } = decodeMessage(ask.code) as SplitMessage;
      await sendTo(await person("Cayl"), {
        kind: "picks",
        splitUid,
        from: mySender(await getSettings())!,
        participantId: onCayls,
        itemIds: ["abcde"],
      });
    });
    const [news] = await cayl.open();
    expect(news.path).toMatch(/^\/split\/\d+$/);
    expect((await cayl.use(() => only(db.splits))).items[0].participantIds).toEqual([onCayls]);
  });

  it("nudge, once a day, and say where to pay", async () => {
    await cayl.use(async () => {
      await updateSettings({ myHandles: { venmo: "cayl-b" } });
      expect(nudgedLately(await person("Gabe"))).toBe(false);
      await nudgeDirectly(await person("Gabe"), "Gabe. Tacos. You know.", undefined);
      expect(nudgedLately(await person("Gabe"))).toBe(true);
    });
    expect(cloud.alerts.at(-1)).toEqual({ on: "Gabe", title: "Cayl", body: "Gabe. Tacos. You know." });
    const [nudge] = await gabe.open();
    expect(nudge.path).toBe(`/person/${(await gabe.use(() => person("Cayl"))).id}`);
    expect((await gabe.use(() => person("Cayl"))).handles?.venmo).toBe("cayl-b");
    // The next one takes its place, and doesn't undo what Gabe wrote down.
    await gabe.use(async () => db.people.update((await person("Cayl")).id!, { handles: { venmo: "mine" } }));
    await cayl.use(async () => nudgeDirectly(await person("Gabe"), "Still waiting", undefined));
    expect(await gabe.open()).toHaveLength(1);
    expect((await gabe.use(() => person("Cayl"))).handles?.venmo).toBe("mine");
  });

  it("don't lose or repeat anything when the connection drops", async () => {
    await cayl.use(async () => {
      await startDeal({ personId: (await only(db.people)).id!, iLend: true, terms: tacos });
      cloud.down = true;
      await expect(deliver()).rejects.toThrow("no connection");
      expect(await findUntold()).toHaveLength(1);
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await gabe.open();
    cloud.down = false;
    await cayl.use(deliver);
    await gabe.open();
    // Read again before it could be cleared.
    await gabe.open();
    expect(await gabe.use(() => db.deals.count())).toBe(1);
    vi.restoreAllMocks();
  });

  it("open the right screen from an alert", async () => {
    await cayl.use(async () => {
      await startDeal({ personId: (await only(db.people)).id!, iLend: true, terms: tacos });
      await deliver();
    });
    await gabe.use(async () => {
      const { mail } = await cloud.as("Gabe").read([{ inbox: (await person("Cayl")).inbox!, name: "" }]);
      const path = await pathForAlert(mail[0].uid);
      expect(path).toBe(`/deal/${(await only(db.deals)).id}`);
      // The app may have been open already, and taken it in before the tap.
      expect(await pathForAlert(mail[0].uid)).toBe(path);
    });
  });

  it("can stop, and the other side finds out when they send", async () => {
    await gabe.use(async () => disconnect((await person("Cayl")).id!));
    expect(cloud.inboxesOf("Gabe")).toEqual([]);
    await cayl.use(async () => {
      await startDeal({ personId: (await only(db.people)).id!, iLend: true, terms: tacos });
      await expect(deliver()).rejects.toThrow("Gabe isn't connected anymore. Send it as a link.");
      expect(isConnected(await person("Gabe"))).toBe(false);
      // Still there to send some other way.
      expect(await findUntold()).toHaveLength(1);
    });
    expect(cloud.inboxesOf("Cayl")).toEqual([]);
  });

  it("take their inboxes with them when they're deleted", async () => {
    await cayl.use(async () => {
      await sendTo(await person("Gabe"), {
        kind: "nudge",
        from: mySender(await getSettings())!,
        text: "Hey",
      });
    });
    await gabe.open();
    await gabe.use(async () => {
      expect(await db.mail.count()).toBe(1);
      await deletePerson((await person("Cayl")).id!);
      expect(await db.mail.count()).toBe(0);
      await vi.waitFor(() => expect(cloud.inboxesOf("Gabe")).toEqual([]));
    });
  });

  it("stop being news once I've looked, and never come up twice", async () => {
    await cayl.use(async () => {
      await startDeal({ personId: (await only(db.people)).id!, iLend: true, terms: tacos });
      await deliver();
    });
    await gabe.open();
    await gabe.use(async () => {
      await acceptDeal((await only(db.deals)).id!);
      const [yes] = await findUntold();
      const message = untoldMessage(yes, mySender(await getSettings())!)!;
      // The first one made it, but the answer to it didn't.
      await sendTo(yes.person, message);
      await sendTo(yes.person, message);
    });
    const mail = await cayl.open();
    expect(mail.map((m) => m.path)).toEqual([expect.stringMatching(/^\/deal\//)]);
    await cayl.use(async () => {
      await seenAt("/");
      expect(await db.mail.count()).toBe(1);
      await seenAt(mail[0].path!);
      expect(await db.mail.count()).toBe(0);
    });
  });

  it("can block someone for good", async () => {
    await gabe.use(async () => block((await person("Cayl")).id!));
    const cayls = await gabe.use(() => person("Cayl"));
    expect(cayls.blocked).toBe(true);
    expect([cayls.inbox, cayls.outbox]).toEqual([undefined, undefined]);
    // Kept, so their links are recognized and turned away.
    expect(cayls.remoteUid).toBeDefined();
  });
});

describe("the line on an alert", () => {
  const from = { uid: "abcdefgh", name: "Gabe" };
  const deal = {
    kind: "deal" as const,
    dealUid: "abcdefgh",
    from,
    action: "offer" as const,
    round: 1,
    senderLends: true,
    terms: { amountCents: 2000, currency: "USD", interestType: "none" as const },
    at: 0,
  };
  it("never says who, because that's the title", () => {
    expect(mailLine(deal)).toBe("Can spot you $20. Deal?");
    expect(mailLine({ ...deal, senderLends: false })).toBe("Wants to borrow $20. Deal?");
    expect(mailLine({ ...deal, terms: { ...deal.terms, startDate: 1 } })).toBe(
      "Added $20 to your tab. Shake on it?",
    );
    expect(mailLine({ ...deal, round: 2 })).toBe("Countered with $20.");
    expect(mailLine({ ...deal, action: "decline" })).toBe("Walked away from $20.");
    const paid = {
      kind: "payment" as const,
      paymentUid: "abcdefgh",
      debtUid: "abcdefgh",
      from,
      amountCents: 1250,
      currency: "USD",
      date: 0,
      description: "Tacos",
    };
    expect(mailLine({ ...paid, action: "sent" })).toBe("Says they sent you $12.50 for Tacos. Got it?");
    expect(mailLine({ ...paid, action: "unseen" })).toBe(
      "Hasn't seen your $12.50 for Tacos yet. Check that it went through.",
    );
  });
});
