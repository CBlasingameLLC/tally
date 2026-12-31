// A trip three phones share, over a pretend iCloud (cloud.ts). The question
// everywhere is whether they all come to the same numbers.

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db/db";
import { ME_ID, type Trip } from "../src/db/models";
import { personNets } from "../src/features/balances";
import { finishMail } from "../src/features/mail";
import { addPerson, deletePerson } from "../src/features/people/api";
import {
  addTrip,
  addTripExpense,
  addTripParticipant,
  addTripSettlement,
  confirmTripSettlement,
  deleteTripExpense,
  deleteTripSettlement,
  ledgerEntriesForTrip,
  removeTripParticipant,
  setTripStatus,
  tripNets,
  updateTrip,
  updateTripExpense,
} from "../src/features/trips/api";
import { sendOut, undoOut } from "../src/features/trips/out";
import {
  collectRooms,
  inviteAgain,
  inviteNow,
  joinTrip,
  leaveTrip,
  shareTrip,
  stepAwayFrom,
  stepOutPlan,
  takeOut,
  thisIs,
  whoIsWho,
} from "../src/features/trips/shared";
import { mailLine } from "../src/lib/mailLine";
import { decodeMessage, type TripMessage } from "../src/lib/messages";
import { encodeEntry, memberFor, paymentCounts, settleUp, type RoomEntry } from "../src/lib/room";
import { equalSplit, participantNetCents } from "../src/lib/tripSplit";
import { Cloud } from "./cloud";
import { connect, deliver, person, Phone } from "./phone";

let cloud: Cloud;
let cayl: Phone;
let gabe: Phone;
let sam: Phone;
let everyone: Phone[];

const trip = async (): Promise<Trip> => (await db.trips.toCollection().first())!;

/** Everyone's balance in the trip, by the name that phone's owner goes by. */
const nets = (phone: Phone) =>
  phone.use(async () => {
    const it = await trip();
    const entries = await ledgerEntriesForTrip(it.id!);
    const named: Record<string, number> = {};
    for (const m of it.members ?? []) {
      const name = m.participantId === ME_ID ? phone.owner : m.name;
      if (it.participantIds.includes(m.participantId)) {
        named[name] = participantNetCents(entries, m.participantId);
      }
    }
    return named;
  });

const endedAs = async (phone: Phone, how: Trip["ended"]) => {
  const { room, ended } = await phone.use(trip);
  expect([room, ended]).toEqual([undefined, how]);
};

/** Every phone catches up, and they had better agree. */
async function allAgree(on: Record<string, number>, phones = everyone) {
  for (const phone of phones) await phone.open();
  for (const phone of phones) expect(await nets(phone), phone.owner).toEqual(on);
}

async function spend(what: string, cents: number, { by = ME_ID, among }: { by?: number; among?: number[] } = {}) {
  const it = await trip();
  return addTripExpense({
    tripId: it.id!,
    description: what,
    totalCents: cents,
    paidByParticipantId: by,
    date: Date.now(),
    splitMode: "equal",
    splits: equalSplit(cents, among ?? it.participantIds),
  });
}

const idOf = async (name: string) => (await person(name)).id!;

/** Take the invite that's waiting on this phone. */
async function join(phone: Phone, same?: Map<string, number>) {
  await phone.open();
  return phone.use(async () => {
    const mail = (await db.mail.toArray()).find((m) => decodeMessage(m.code)?.kind === "trip")!;
    const message = decodeMessage(mail.code) as TripMessage;
    const id = await joinTrip(message, (await db.people.get(mail.personId))!, same);
    await finishMail(mail.code);
    await deliver();
    return id;
  });
}

/** Cayl starts Cabo with Gabe and Sam, who only know Cayl. */
beforeEach(async () => {
  cloud = new Cloud();
  cayl = await new Phone(cloud, "Cayl").setUp();
  gabe = await new Phone(cloud, "Gabe").setUp();
  sam = await new Phone(cloud, "Sam").setUp();
  everyone = [cayl, gabe, sam];
  await cayl.use(async () => {
    const participantIds = [ME_ID, await addPerson("Gabe"), await addPerson("Sam")];
    await addTrip({ name: "Cabo", currency: "USD", participantIds });
  });
  await connect(cayl, gabe);
  await connect(cayl, sam);
  cloud.alerts = [];
});

async function shared() {
  await cayl.use(async () => shareTrip((await trip()).id!));
  await join(gabe);
  await join(sam);
  for (const phone of everyone) await phone.open();
  cloud.alerts = [];
}

describe("sharing a trip", () => {
  it("invites friends in the app, and puts nothing on their phone until they say yes", async () => {
    await cayl.use(async () => {
      await spend("Airbnb", 90000);
      await shareTrip((await trip()).id!);
    });
    expect(cloud.alerts).toEqual([
      { on: "Gabe", title: "Cayl", body: "Added you to Cabo. Want in?" },
      { on: "Sam", title: "Cayl", body: "Added you to Cabo. Want in?" },
    ]);
    const [mail] = await gabe.open();
    expect(mail.path).toBeUndefined();
    expect(await gabe.use(() => db.trips.count())).toBe(0);
    expect(await gabe.use(() => db.people.count())).toBe(1);

    await join(gabe);
    await join(sam);
    await allAgree({ Cayl: 60000, Gabe: -30000, Sam: -30000 });
    // It shows up on Cayl's tab like anything else would.
    await gabe.use(async () => {
      expect((await personNets(await idOf("Cayl")))[0].netCents).toBe(-30000);
    });
  });

  it("has to have a name on it, and me in it", async () => {
    await cayl.use(async () => {
      const id = await addTrip({ name: "Their thing", currency: "USD", participantIds: [1, 2] });
      await expect(shareTrip(id)).rejects.toThrow("Add yourself");
    });
  });

  it("leaves nothing half open when iCloud can't be reached", async () => {
    cloud.down = true;
    await cayl.use(async () => {
      await expect(shareTrip((await trip()).id!)).rejects.toThrow("no connection");
      expect((await trip()).room).toBeUndefined();
    });
    cloud.down = false;
    await cayl.use(async () => shareTrip((await trip()).id!));
    await join(gabe);
    await allAgree({ Cayl: 0, Gabe: 0, Sam: 0 }, [cayl, gabe]);
  });

  it("waits for a friend I'm not connected with yet, then invites them by itself", async () => {
    const zoe = await new Phone(cloud, "Zoe").setUp();
    await cayl.use(async () => {
      await addTripParticipant((await trip()).id!, await addPerson("Zoe"));
    });
    await shared();
    await cayl.use(async () => {
      expect((await trip()).members!.filter((m) => m.wanted).map((m) => m.name)).toEqual(["Zoe"]);
    });
    await connect(cayl, zoe);
    await cayl.open();
    expect(cloud.alerts.filter((a) => a.on === "Zoe").map((a) => a.body)).toContain(
      "Added you to Cabo. Want in?",
    );
    await join(zoe);
    everyone.push(zoe);
    await zoe.use(async () => {
      await spend("Tacos", 4000);
      await deliver();
    });
    await allAgree({ Cayl: -1000, Gabe: -1000, Sam: -1000, Zoe: 3000 });
  });
});

describe("anyone can add", () => {
  beforeEach(shared);

  it("lands on everyone's phone, whoever added it", async () => {
    await gabe.use(async () => {
      await spend("Uber", 3000);
      await deliver();
    });
    await allAgree({ Cayl: -1000, Gabe: 2000, Sam: -1000 });
    await sam.use(async () => {
      await spend("Dinner", 9000);
      await deliver();
    });
    await allAgree({ Cayl: -4000, Gabe: -1000, Sam: 5000 });
    // Gabe and Sam never connected with each other, and it still adds up.
    await gabe.use(async () => {
      expect((await personNets(await idOf("Sam")))[0].netCents).toBe(-1000);
    });
  });

  it("tells the others, in words that never name who's talking", async () => {
    await gabe.use(async () => {
      await spend("Uber", 4200);
      await deliver();
    });
    expect(cloud.alerts).toEqual([
      { on: "Cayl", title: "Cabo", body: "Added Uber: $42." },
      { on: "Sam", title: "Cabo", body: "Added Uber: $42." },
    ]);
  });

  it("can be put down for somebody else", async () => {
    await gabe.use(async () => {
      await spend("Airbnb", 60000, { by: await idOf("Cayl") });
      await deliver();
    });
    await allAgree({ Cayl: 40000, Gabe: -20000, Sam: -20000 });
    // Cayl paid, so Cayl can fix it. Sam only owes a part of it.
    await sam.use(async () => {
      const [e] = await db.tripExpenses.toArray();
      await expect(deleteTripExpense(e.id!)).rejects.toThrow("Only whoever added it");
    });
    await cayl.use(async () => {
      const [e] = await db.tripExpenses.toArray();
      await updateTripExpense(e.id!, {
        totalCents: 30000,
        splits: equalSplit(30000, (await trip()).participantIds),
      });
      await deliver();
    });
    await allAgree({ Cayl: 20000, Gabe: -10000, Sam: -10000 });
  });

  it("keeps who had what on a receipt", async () => {
    await sam.use(async () => {
      const it = await trip();
      const cayls = await idOf("Cayl");
      await addTripExpense({
        tripId: it.id!,
        description: "Nobu",
        totalCents: 5500,
        paidByParticipantId: ME_ID,
        date: Date.now(),
        splitMode: "itemized",
        splits: [
          { participantId: ME_ID, amountCents: 2200 },
          { participantId: cayls, amountCents: 3300 },
        ],
        items: [
          { description: "Roll", amountCents: 2000, participantIds: [ME_ID] },
          { description: "Steak", amountCents: 3000, participantIds: [cayls] },
        ],
        taxCents: 500,
        tipCents: 0,
        discountCents: 0,
      });
      await deliver();
    });
    await allAgree({ Cayl: -3300, Gabe: 0, Sam: 5500 - 2200 });
    await cayl.use(async () => {
      const [e] = await db.tripExpenses.toArray();
      expect(e.items!.map((i) => [i.description, i.participantIds])).toEqual([
        ["Roll", [await idOf("Sam")]],
        ["Steak", [ME_ID]],
      ]);
    });
  });
});

describe("things people really type", () => {
  beforeEach(shared);

  it("keeps every phone on the same numbers, however long the words are", async () => {
    // Cut in the middle of an emoji, if you count the way computers do.
    const long = `${"a".repeat(119)}🌮 and more`;
    await cayl.use(async () => {
      await updateTrip((await trip()).id!, { name: long });
      await spend(long, 3000);
      await spend("   ", 600);
      await deliver();
    });
    await gabe.open();
    await gabe.use(async () => {
      const it = await trip();
      expect(it.name).toBe("a".repeat(119));
      const [taco, blank] = await db.tripExpenses.orderBy("id").toArray();
      expect([taco.description, blank.description]).toEqual(["a".repeat(119), "Expense"]);
      await addTripSettlement(it.id!, ME_ID, await idOf("Cayl"), 1200, Date.now(), "z".repeat(500));
      await deliver();
    });
    await cayl.open();
    await cayl.use(async () => {
      const [payment] = await db.tripSettlements.toArray();
      expect(payment.note).toHaveLength(280);
      await confirmTripSettlement(payment.id!);
      await deliver();
    });
    await allAgree({ Cayl: 1200, Gabe: 0, Sam: -1200 });
  });

  it("says so when there's no way to send something", async () => {
    await cayl.use(async () => {
      const it = await trip();
      const id = await spend("A whole island", 30_000_000_000);
      const [out] = await db.tripOut.toArray();
      await expect(sendOut(it, out)).rejects.toThrow('"A whole island" can\'t be shared');
      await deleteTripExpense(id);
    });
    await allAgree({ Cayl: 0, Gabe: 0, Sam: 0 });
  });
});

describe("changing your mind", () => {
  beforeEach(shared);

  it("undoes an expense nobody's heard about", async () => {
    await gabe.use(async () => {
      await spend("Uber", 3000);
      const [out] = await db.tripOut.toArray();
      await undoOut(out)!();
      expect(await db.tripExpenses.count()).toBe(0);
      expect(await db.tripOut.count()).toBe(0);
    });
  });

  it("undoes a change and a delete back to what everyone has", async () => {
    await gabe.use(async () => {
      const id = await spend("Uber", 3000);
      await deliver();
      await updateTripExpense(id, { description: "Lyft" });
      await updateTripExpense(id, { description: "Waymo" });
      await deleteTripExpense(id);
      expect(await db.tripOut.count()).toBe(1);
      await undoOut((await db.tripOut.toArray())[0])!();
      expect((await db.tripExpenses.get(id))!.description).toBe("Uber");
    });
    await allAgree({ Cayl: -1000, Gabe: 2000, Sam: -1000 });
  });

  it("takes an expense off everybody's phone, for good", async () => {
    const id = await gabe.use(async () => {
      const made = await spend("Uber", 3000);
      await deliver();
      return made;
    });
    await allAgree({ Cayl: -1000, Gabe: 2000, Sam: -1000 });
    await gabe.use(async () => {
      await deleteTripExpense(id);
      await deliver();
    });
    // The one who started the trip was fixing a typo at the time.
    await cayl.use(async () => {
      const [e] = await db.tripExpenses.toArray();
      await updateTripExpense(e.id!, { description: "Uber home" });
      await deliver();
    });
    await allAgree({ Cayl: 0, Gabe: 0, Sam: 0 });
  });

  it("goes with the later of two changes, on every phone", async () => {
    await gabe.use(async () => {
      await spend("Uber", 3000);
      await deliver();
    });
    for (const phone of everyone) await phone.open();
    const change = async (cents: number) => {
      const [e] = await db.tripExpenses.toArray();
      await updateTripExpense(e.id!, {
        totalCents: cents,
        splits: equalSplit(cents, (await trip()).participantIds),
      });
    };
    // Both without a connection, then one after the other.
    await cayl.use(() => change(6000));
    await gabe.use(() => change(9000));
    await cayl.use(deliver);
    await gabe.use(async () => {
      // Reads Cayl's first, and keeps its own until it's had its say.
      await collectRooms();
      expect((await db.tripExpenses.toArray())[0].totalCents).toBe(9000);
      await deliver();
    });
    await allAgree({ Cayl: -3000, Gabe: 6000, Sam: -3000 });
  });

  it("sends the same thing once, however often it's tried", async () => {
    await gabe.use(async () => {
      await spend("Uber", 3000);
      const outs = await db.tripOut.toArray();
      await deliver();
      // The answer got lost, so it's still there to be sent.
      await db.tripOut.bulkPut(outs);
      await deliver();
      expect(await db.tripOut.count()).toBe(0);
    });
    await allAgree({ Cayl: -1000, Gabe: 2000, Sam: -1000 });
    expect(await sam.use(() => db.tripExpenses.count())).toBe(1);
  });
});

describe("paying up", () => {
  beforeEach(async () => {
    await shared();
    await cayl.use(async () => {
      await spend("Airbnb", 90000);
      await deliver();
    });
    for (const phone of everyone) await phone.open();
    cloud.alerts = [];
  });

  const pay = (phone: Phone, to: string, cents: number) =>
    phone.use(async () => {
      await addTripSettlement((await trip()).id!, ME_ID, await idOf(to), cents);
      await deliver();
    });

  it("counts once the person who was owed says it came", async () => {
    await pay(gabe, "Cayl", 30000);
    expect(cloud.alerts.map((a) => a.body)).toEqual(["Paid Cayl $300.", "Paid Cayl $300."]);
    await allAgree({ Cayl: 60000, Gabe: -30000, Sam: -30000 });
    await cayl.use(async () => {
      const [p] = await db.tripSettlements.toArray();
      expect(paymentCounts(await trip(), p)).toBe(false);
      await confirmTripSettlement(p.id!);
      await deliver();
    });
    await allAgree({ Cayl: 30000, Gabe: 0, Sam: -30000 });
  });

  it("counts right away when it's the person who was owed writing it down", async () => {
    await cayl.use(async () => {
      await addTripSettlement((await trip()).id!, await idOf("Gabe"), ME_ID, 30000);
      await deliver();
    });
    await allAgree({ Cayl: 30000, Gabe: 0, Sam: -30000 });
  });

  it("leaves nothing between friends once the group is even", async () => {
    // Paying whoever the list says, which isn't always whoever bought it.
    const rows = async () => {
      const it = await trip();
      return settleUp(it, await tripNets(it));
    };
    await sam.use(async () => {
      await spend("Tacos", 6000);
      await deliver();
    });
    for (const phone of everyone) await phone.open();
    for (const phone of [...everyone, ...everyone]) {
      await phone.open();
      await phone.use(async () => {
        const it = await trip();
        for (const p of await db.tripSettlements.toArray()) {
          if (p.toParticipantId === ME_ID && !paymentCounts(it, p)) await confirmTripSettlement(p.id!);
        }
        for (const s of await rows()) {
          if (s.fromParticipantId === ME_ID) {
            await addTripSettlement(it.id!, ME_ID, s.toParticipantId, s.amountCents);
          }
        }
        await deliver();
      });
    }
    await allAgree({ Cayl: 0, Gabe: 0, Sam: 0 });
    for (const phone of everyone) {
      await phone.use(async () => {
        expect(await rows()).toEqual([]);
        for (const p of await db.people.toArray()) {
          expect((await personNets(p.id!))[0].netCents, `${phone.owner} and ${p.name}`).toBe(0);
        }
      });
    }
  });

  it("comes off when it never showed up", async () => {
    await pay(gabe, "Cayl", 30000);
    await cayl.open();
    cloud.alerts = [];
    await cayl.use(async () => {
      await deleteTripSettlement((await db.tripSettlements.toArray())[0].id!);
      await deliver();
    });
    expect(cloud.alerts[0].body).toBe("Hasn't seen $300 from Gabe yet.");
    await allAgree({ Cayl: 60000, Gabe: -30000, Sam: -30000 });
    expect(await gabe.use(() => db.tripSettlements.count())).toBe(0);
  });

  it("takes everyone's word for people who aren't on the app", async () => {
    await cayl.use(async () => {
      const id = await addPerson("Zoe");
      await addTripParticipant((await trip()).id!, id);
      await deliver();
      await addTripExpense({
        tripId: (await trip()).id!,
        description: "Boat",
        totalCents: 10000,
        paidByParticipantId: id,
        date: Date.now(),
        splitMode: "equal",
        splits: equalSplit(10000, [ME_ID, id]),
      });
      await addTripSettlement((await trip()).id!, ME_ID, id, 5000);
      await deliver();
    });
    await allAgree({ Cayl: 60000, Gabe: -30000, Sam: -30000, Zoe: 0 });

    // It still counts once Zoe's in: it was written down before Zoe could say.
    const zoe = await new Phone(cloud, "Zoe").setUp();
    await connect(cayl, zoe);
    await cayl.open();
    await join(zoe);
    everyone.push(zoe);
    await allAgree({ Cayl: 60000, Gabe: -30000, Sam: -30000, Zoe: 0 });
    // From now on it's Zoe's word.
    await cayl.use(async () => {
      await addTripSettlement((await trip()).id!, ME_ID, await idOf("Zoe"), 1000);
      await deliver();
    });
    await allAgree({ Cayl: 60000, Gabe: -30000, Sam: -30000, Zoe: 0 });
  });
});

describe("saying what isn't yours to say", () => {
  beforeEach(async () => {
    await shared();
    await cayl.use(async () => {
      await spend("Airbnb", 90000);
      await deliver();
    });
    for (const phone of everyone) await phone.open();
  });

  /** Skip the app and put something in the room by hand. */
  const forge = (phone: Phone, entry: RoomEntry, key = `forged${Math.random()}`.slice(0, 20)) =>
    phone.use(async () => {
      await cloud
        .roomsFor(phone.owner)
        .post((await trip()).room!, [{ key, code: encodeEntry(entry) }]);
    });
  const only = (phone: Phone) =>
    phone.use(async () => ({
      e: (await db.tripExpenses.toArray())[0],
      p: (await db.tripSettlements.toArray())[0],
      t: await trip(),
    }));
  const honest = { Cayl: 60000, Gabe: -30000, Sam: -30000 };

  it("can't take off somebody else's expense", async () => {
    const { e } = await only(sam);
    await forge(sam, { kind: "gone", uid: e.uid! });
    await allAgree(honest, [cayl, gabe]);
  });

  it("can't change somebody else's expense", async () => {
    const { e, t } = await only(sam);
    const mids = t.members!.map((m) => m.mid);
    await forge(sam, {
      kind: "expense",
      uid: e.uid!,
      what: "Airbnb",
      cents: 90000,
      paidBy: mids[2],
      date: Date.now(),
      mode: "equal",
      parts: mids.map((mid) => ({ mid, cents: 30000 })),
    });
    await allAgree(honest, [cayl, gabe]);
  });

  it("can't say a payment reached somebody else", async () => {
    await gabe.use(async () => {
      await addTripSettlement((await trip()).id!, ME_ID, await idOf("Cayl"), 30000);
      await deliver();
    });
    const { p } = await only(gabe);
    await forge(gabe, { kind: "got", uid: p.uid! });
    await allAgree(honest);
  });

  it("can't change a payment once it's been confirmed", async () => {
    await gabe.use(async () => {
      await addTripSettlement((await trip()).id!, ME_ID, await idOf("Cayl"), 1000);
      await deliver();
    });
    await cayl.open();
    await cayl.use(async () => {
      await confirmTripSettlement((await db.tripSettlements.toArray())[0].id!);
      await deliver();
    });
    const { p, t } = await only(gabe);
    const mid = (id: number) => t.members!.find((m) => m.participantId === id)!.mid;
    await forge(gabe, {
      kind: "paid",
      uid: p.uid!,
      from: mid(ME_ID),
      to: mid(p.toParticipantId),
      cents: 30000,
      date: Date.now(),
    });
    await allAgree({ Cayl: 59000, Gabe: -29000, Sam: -30000 });
  });

  it("can't decide who's in it", async () => {
    const { t } = await only(gabe);
    await forge(gabe, {
      kind: "roster",
      name: "Gabe's trip",
      currency: "USD",
      members: t.members!.slice(0, 2).map(({ mid, name }) => ({ mid, name })),
    });
    await allAgree(honest);
    expect(await sam.use(async () => (await trip()).name)).toBe("Cabo");
  });

  it("still agrees when someone's taken off just as a friend counts them in", async () => {
    await cayl.use(async () => {
      await addTripParticipant((await trip()).id!, await addPerson("Zoe"));
      await deliver();
    });
    for (const phone of everyone) await phone.open();
    await gabe.use(async () => {
      await spend("Boat", 4000);
    });
    await cayl.use(async () => {
      await removeTripParticipant((await trip()).id!, await idOf("Zoe"));
      await deliver();
    });
    await gabe.use(deliver);
    await allAgree({ Cayl: 59000, Gabe: -27000, Sam: -31000, Zoe: -1000 });
  });

  it("ignores anything that doesn't add up, or is about nobody", async () => {
    const { t } = await only(gabe);
    const mids = t.members!.map((m) => m.mid);
    const expense = {
      kind: "expense" as const,
      uid: "abcd1234",
      what: "Gold",
      cents: 90000,
      paidBy: mids[1],
      date: Date.now(),
      mode: "custom" as const,
    };
    await forge(gabe, { ...expense, parts: [{ mid: mids[0], cents: 99000 }] });
    await forge(gabe, { ...expense, uid: "abcd1235", parts: [{ mid: "nobody12", cents: 90000 }] });
    await forge(gabe, { ...expense, uid: "abcd1236", parts: [{ mid: mids[0], cents: -5 }, { mid: mids[1], cents: 90005 }] });
    await allAgree(honest);
  });

  it("can't use an invite that was meant for somebody else", async () => {
    const message = await cayl.use(async () => {
      const it = await trip();
      await inviteAgain(it, it.members!.find((m) => m.name === "Gabe")!.mid);
      return cloud;
    });
    expect(message).toBe(cloud);
    const [mail] = await gabe.open();
    const jordan = await new Phone(cloud, "Jordan").setUp();
    await cayl.use(() => addPerson("Jordan"));
    await connect(cayl, jordan);
    // Jordan got hold of Gabe's key. It opens the door, and nothing Jordan says
    // is on the list as anybody's word.
    await jordan.use(async () => {
      await joinTrip(decodeMessage(mail.code) as TripMessage, await person("Cayl"));
      await spend("Gold", 90000);
      await deliver();
    });
    await allAgree(honest, [cayl, sam]);
  });
});

describe("who's who", () => {
  it("knows friends by their iCloud, and asks about the ones it can't be sure of", async () => {
    await gabe.use(() => addPerson("Sam"));
    await sam.use(() => addPerson("Gabe"));
    await connect(sam, gabe);
    const zoe = await new Phone(cloud, "Zoe").setUp();
    await zoe.use(() => addPerson("Sam Lee"));
    await cayl.use(async () => {
      await addTripParticipant((await trip()).id!, await addPerson("Zoe"));
    });
    await connect(cayl, zoe);
    await cayl.use(async () => shareTrip((await trip()).id!));

    await gabe.open();
    await gabe.use(async () => {
      const mail = (await db.mail.toArray()).find((m) => decodeMessage(m.code)?.kind === "trip")!;
      const message = decodeMessage(mail.code) as TripMessage;
      expect(mailLine(message)).toBe("Added you to Cabo. Want in?");
      const them = await whoIsWho(message, await person("Cayl"));
      expect(them.map((w) => [w.name, w.person?.name, w.maybe?.name])).toEqual([
        ["Cayl", "Cayl", undefined],
        ["Sam", "Sam", undefined],
        ["Zoe", undefined, undefined],
      ]);
    });
    await join(gabe);
    expect(await gabe.use(() => db.people.count())).toBe(3);

    // Zoe has a Sam Lee, who may or may not be this Sam.
    await zoe.open();
    const maybe = await zoe.use(async () => {
      const mail = (await db.mail.toArray()).find((m) => decodeMessage(m.code)?.kind === "trip")!;
      const them = await whoIsWho(decodeMessage(mail.code) as TripMessage, await person("Cayl"));
      return them.find((w) => w.name === "Sam")!;
    });
    expect(maybe.maybe?.name).toBe("Sam Lee");
    await join(zoe);
    await zoe.use(async () => {
      expect((await db.people.toArray()).map((p) => p.name).sort()).toEqual([
        "Cayl",
        "Gabe",
        "Sam (Cabo)",
        "Sam Lee",
      ]);
      await spend("Tacos", 4000);
      const it = await trip();
      await thisIs(it.id!, maybe.mid, await idOf("Sam Lee"));
      expect(await person("Sam (Cabo)")).toBeUndefined();
      expect((await personNets(await idOf("Sam Lee")))[0].netCents).toBe(1000);
      await deliver();
    });
    await gabe.open();
    expect(await nets(gabe)).toEqual({ Cayl: -1000, Gabe: -1000, Sam: -1000, Zoe: 3000 });
  });

  it("doesn't let a friend be deleted out from under a shared trip", async () => {
    await shared();
    await cayl.use(async () => {
      await expect(deletePerson(await idOf("Gabe"))).rejects.toThrow("Cabo");
    });
  });
});

describe("coming and going", () => {
  beforeEach(async () => {
    await shared();
    await gabe.use(async () => {
      await spend("Uber", 3000);
      await deliver();
    });
    for (const phone of everyone) await phone.open();
  });
  const cabo = { Cayl: -1000, Gabe: 2000, Sam: -1000 };

  it("can be renamed by whoever started it", async () => {
    await cayl.use(async () => {
      await updateTrip((await trip()).id!, { name: "Cabo 2027" });
      await deliver();
    });
    await allAgree(cabo);
    expect(await sam.use(async () => (await trip()).name)).toBe("Cabo 2027");
  });

  it("comes back by itself when somebody adds to one I'd put away", async () => {
    const status = async () => (await trip()).status;
    await gabe.use(async () => setTripStatus((await trip()).id!, "settled"));
    await gabe.open();
    expect(await gabe.use(status)).toBe("settled");
    await sam.use(async () => {
      await spend("One last Uber", 3000);
      await deliver();
    });
    await gabe.open();
    expect(await gabe.use(status)).toBe("active");
    // Putting it away is between me and my own phone.
    expect(await cayl.use(status)).toBe("active");
  });

  it("lets somebody leave with a copy, and what they spent still counts", async () => {
    await gabe.use(async () => leaveTrip(await trip()));
    await allAgree(cabo);
    await gabe.use(async () => {
      expect([(await trip()).room, (await trip()).ended]).toEqual([undefined, "left"]);
      await spend("Just me", 500);
      expect(await db.tripOut.count()).toBe(0);
    });
    await cayl.use(async () => {
      const left = (await trip()).members!.find((m) => m.name === "Gabe")!;
      expect(left.left).toBe(true);
      await spend("Dinner", 3000, { among: [ME_ID, await idOf("Sam")] });
      await deliver();
    });
    await allAgree({ Cayl: 500, Gabe: 2000, Sam: -2500 }, [cayl, sam]);

    // And back in: the room's version replaces the copy.
    await cayl.use(async () => inviteAgain(await trip(), (await trip()).members![1].mid));
    await join(gabe);
    await allAgree({ Cayl: 500, Gabe: 2000, Sam: -2500 });
    expect(await gabe.use(() => db.trips.count())).toBe(1);
    expect(await cayl.use(async () => (await trip()).members![1].left)).toBeFalsy();
  });

  it("shuts someone out when they're taken off, and their phone keeps a copy", async () => {
    await cayl.use(async () => {
      const it = await trip();
      await takeOut(it, it.members!.find((m) => m.name === "Sam")!.mid);
      await deliver();
      await spend("Dinner", 2000, { among: [ME_ID, await idOf("Gabe")] });
      await deliver();
    });
    await allAgree({ Cayl: 0, Gabe: 1000, Sam: -1000 }, [cayl, gabe]);
    await sam.open();
    await endedAs(sam, "closed");
    expect(await nets(sam)).toEqual(cabo);
  });

  it("drops someone from the list who had no part in anything", async () => {
    await cayl.use(async () => {
      const id = await addPerson("Zoe");
      await addTripParticipant((await trip()).id!, id);
      await deliver();
    });
    await allAgree({ ...cabo, Zoe: 0 });
    await cayl.use(async () => {
      await removeTripParticipant((await trip()).id!, await idOf("Zoe"));
      await deliver();
    });
    await allAgree(cabo);
  });

  it("ends for everyone when the one who started it closes it", async () => {
    await cayl.use(async () => leaveTrip(await trip()));
    await gabe.open();
    await endedAs(gabe, "closed");
    // Sam was adding something right then.
    await sam.use(async () => {
      await spend("Tacos", 3000);
      await deliver();
      expect([(await trip()).room, (await trip()).ended]).toEqual([undefined, "closed"]);
      expect(await db.tripExpenses.count()).toBe(2);
    });
    // Opened up again, everyone's back to the same trip.
    await cayl.use(async () => shareTrip((await trip()).id!));
    await join(gabe);
    await join(sam);
    await allAgree(cabo);
  });

  it("invites somebody again, and says when that didn't work", async () => {
    const it_ = await cayl.use(trip);
    const { mid } = await cayl.use(async () => memberFor(it_, await idOf("Sam"))!);
    cloud.down = true;
    await cayl.use(async () => {
      await expect(inviteAgain(it_, mid)).rejects.toThrow("didn't go through");
    });
    cloud.down = false;
    await cayl.use(() => inviteNow(it_.id!, mid));
    await join(sam);
    await sam.use(async () => {
      await spend("Tacos", 3000);
      await deliver();
    });
    await allAgree({ Cayl: -2000, Gabe: 1000, Sam: 1000 });
  });

  it("says what blocking someone does before it does it", async () => {
    expect(await cayl.use(async () => stepOutPlan(await idOf("Sam")))).toEqual([
      "They'll be out of Cabo.",
    ]);
    expect(await gabe.use(async () => stepOutPlan(await idOf("Cayl")))).toEqual([
      "You'll leave Cabo.",
    ]);
    expect(await gabe.use(async () => stepOutPlan(await idOf("Sam")))).toEqual([
      "You'll both still be in Cabo, since someone else started it.",
    ]);
  });

  it("steps away from somebody who's been blocked", async () => {
    await cayl.use(async () => stepAwayFrom(await idOf("Sam")));
    await sam.open();
    expect(await sam.use(async () => (await trip()).room)).toBeUndefined();
    await gabe.use(async () => stepAwayFrom(await idOf("Cayl")));
    expect(await gabe.use(async () => (await trip()).room)).toBeUndefined();
  });

  it("catches up from nothing on a phone that lost its place", async () => {
    await sam.use(async () => {
      await db.trips.toCollection().modify({ cursor: undefined });
      await collectRooms();
      expect(await db.tripExpenses.count()).toBe(1);
    });
    await allAgree(cabo);
  });
});

describe("whatever order it all happens in", () => {
  /** The trip as this phone has it, in names every phone shares. */
  const ledger = () => {
    const mids = async () => {
      const { members } = await trip();
      return (id: number) => members!.find((m) => m.participantId === id)!.mid;
    };
    return mids().then(async (mid) => ({
      expenses: (await db.tripExpenses.toArray())
        .map((e) => [e.uid, e.description, e.totalCents, mid(e.paidByParticipantId), e.by, e.sentAt])
        .sort(),
      payments: (await db.tripSettlements.toArray())
        .map((p) => [p.uid, p.amountCents, mid(p.fromParticipantId), mid(p.toParticipantId), p.gotAt === undefined])
        .sort(),
      nets: await ledgerEntriesForTrip((await trip()).id!).then(async (entries) =>
        (await trip()).participantIds
          .map((id) => [mid(id), participantNetCents(entries, id)])
          .sort(),
      ),
      settle: settleUp(await trip(), await tripNets(await trip())).map((s) => [
        mid(s.fromParticipantId),
        mid(s.toParticipantId),
        s.amountCents,
      ]),
    }));
  };

  it.each([1, 2, 3, 4, 5, 6])("comes out the same on every phone (%i)", async (seed) => {
    await shared();
    // A tiny generator, so a failure can be played again.
    let n = seed * 7919;
    const roll = (max: number) => (n = (n * 48271) % 2147483647) % max;
    const pick = <T>(from: T[]): T | undefined => from[roll(from.length)];
    const ignore = () => {};

    for (let step = 0; step < 45; step++) {
      const phone = pick(everyone)!;
      await phone.use(async () => {
        const it = await trip();
        const expense = pick(await db.tripExpenses.toArray());
        const payment = pick(await db.tripSettlements.toArray());
        switch (roll(10)) {
          case 0:
          case 1:
            await spend(`Thing ${step}`, 100 + roll(9000), { by: pick(it.participantIds) });
            break;
          case 2: {
            const cents = 100 + roll(9000);
            const splits = equalSplit(cents, it.participantIds);
            if (expense) await updateTripExpense(expense.id!, { totalCents: cents, splits }).catch(ignore);
            break;
          }
          case 3:
            if (expense) await deleteTripExpense(expense.id!).catch(ignore);
            break;
          case 4: {
            const [from, to] = [pick(it.participantIds)!, pick(it.participantIds)!];
            if (from !== to) await addTripSettlement(it.id!, from, to, 100 + roll(3000));
            break;
          }
          case 5:
            if (payment?.toParticipantId === ME_ID && !paymentCounts(it, payment)) {
              await confirmTripSettlement(payment.id!);
            }
            break;
          case 6:
            if (payment) await deleteTripSettlement(payment.id!).catch(ignore);
            break;
          case 7: {
            const out = pick(await db.tripOut.toArray());
            if (out) await undoOut(out)?.();
            break;
          }
          case 8:
            await deliver();
            break;
          case 9:
            await collectRooms();
        }
      });
    }
    for (const phone of everyone) await phone.use(deliver);
    for (const phone of everyone) await phone.open();
    const want = await cayl.use(ledger);
    expect(want.nets.reduce((sum, [, cents]) => sum + (cents as number), 0)).toBe(0);
    for (const phone of everyone) expect(await phone.use(ledger), phone.owner).toEqual(want);
  });
});
