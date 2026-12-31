import { describe, expect, it } from "vitest";
import {
  equalSplit,
  expenseLedgerEntries,
  pairwiseNetCents,
  participantNetCents,
  settlementLedgerEntry,
  simplifyDebts,
  splitItemizedReceipt,
  type LedgerEntry,
} from "../src/lib/tripSplit";

describe("equalSplit", () => {
  it("divides evenly when it divides evenly", () => {
    expect(equalSplit(300, [1, 2, 3])).toEqual([
      { participantId: 1, amountCents: 100 },
      { participantId: 2, amountCents: 100 },
      { participantId: 3, amountCents: 100 },
    ]);
  });

  it("distributes remainder cents to the first participants, summing exactly", () => {
    const splits = equalSplit(100, [1, 2, 3]);
    expect(splits.map((s) => s.amountCents)).toEqual([34, 33, 33]);
    expect(splits.reduce((sum, s) => sum + s.amountCents, 0)).toBe(100);
  });

  it("returns an empty array for no participants", () => {
    expect(equalSplit(100, [])).toEqual([]);
  });
});

describe("expenseLedgerEntries", () => {
  it("creates an edge from each non-payer to the payer", () => {
    const entries = expenseLedgerEntries(1, [
      { participantId: 1, amountCents: 34 },
      { participantId: 2, amountCents: 33 },
      { participantId: 3, amountCents: 33 },
    ]);
    expect(entries).toEqual([
      { fromParticipantId: 2, toParticipantId: 1, amountCents: 33 },
      { fromParticipantId: 3, toParticipantId: 1, amountCents: 33 },
    ]);
  });

  it("produces no edges when the payer covers the whole expense alone", () => {
    expect(expenseLedgerEntries(1, [{ participantId: 1, amountCents: 100 }])).toEqual(
      [],
    );
  });
});

describe("pairwiseNetCents / participantNetCents", () => {
  // Person 1 paid $30 split three ways among 1,2,3 (2 and 3 each owe 1 $10).
  // Person 2 paid $20 split two ways among 2,3 (3 owes 2 $10).
  const entries: LedgerEntry[] = [
    ...expenseLedgerEntries(1, [
      { participantId: 1, amountCents: 1000 },
      { participantId: 2, amountCents: 1000 },
      { participantId: 3, amountCents: 1000 },
    ]),
    ...expenseLedgerEntries(2, [
      { participantId: 2, amountCents: 1000 },
      { participantId: 3, amountCents: 1000 },
    ]),
  ];

  it("is positive when the second person owes the first", () => {
    // 2 owes 1 $10 -> from 1's perspective (owed to them), positive.
    expect(pairwiseNetCents(entries, 1, 2)).toBe(1000);
    // from 2's perspective (they owe), negative.
    expect(pairwiseNetCents(entries, 2, 1)).toBe(-1000);
  });

  it("only reflects direct edges between the pair, not transitive debt", () => {
    // 3 owes 2 directly $10 (the uber split); 3's debt to 1 doesn't leak in.
    expect(pairwiseNetCents(entries, 2, 3)).toBe(1000);
    expect(pairwiseNetCents(entries, 3, 2)).toBe(-1000);
  });

  it("sums a participant's overall net position across all pairs", () => {
    expect(participantNetCents(entries, 1)).toBe(2000); // owed $10 by 2 and by 3
    expect(participantNetCents(entries, 2)).toBe(0); // owes 1 $10, owed $10 by 3
    expect(participantNetCents(entries, 3)).toBe(-2000); // owes 1 $10 and 2 $10

    // Consistency: summing pairwise nets against every other participant
    // equals the aggregate participant net.
    const others = [1, 2, 3];
    for (const id of others) {
      const total = others
        .filter((o) => o !== id)
        .reduce((sum, o) => sum + pairwiseNetCents(entries, id, o), 0);
      expect(total).toBe(participantNetCents(entries, id));
    }
  });

  it("a settlement cancels the debt it pays off", () => {
    // 3 pays 1 $10 cash, settling the debt from expense 1.
    const settlement = settlementLedgerEntry({
      fromParticipantId: 3,
      toParticipantId: 1,
      amountCents: 1000,
    });
    const withSettlement = [...entries, settlement];
    expect(pairwiseNetCents(withSettlement, 3, 1)).toBe(0);
    // 3 still owes 2 $10 — unaffected by the settlement with 1.
    expect(pairwiseNetCents(withSettlement, 3, 2)).toBe(-1000);
  });
});

describe("simplifyDebts", () => {
  it("breaks ties the same way whatever the ids are and whoever comes first", () => {
    const names = ["ana", "bo", "cy", "di"];
    const cents = { ana: -500, bo: -500, cy: 500, di: 500 };
    const onAPhone = (ids: number[]) => {
      const nets = names.map((n, i) => ({ participantId: ids[i], netCents: cents[n as "ana"] }));
      const nameOf = (id: number) => names[ids.indexOf(id)];
      nets.sort((a, b) => a.participantId - b.participantId);
      return simplifyDebts(nets, nameOf).map((s) => [nameOf(s.fromParticipantId), nameOf(s.toParticipantId)]);
    };
    expect(onAPhone([0, 1, 2, 3])).toEqual([["ana", "cy"], ["bo", "di"]]);
    expect(onAPhone([9, 0, 7, 2])).toEqual(onAPhone([0, 1, 2, 3]));
  });

  it("returns nothing when everyone is already settled", () => {
    expect(
      simplifyDebts([
        { participantId: 1, netCents: 0 },
        { participantId: 2, netCents: 0 },
      ]),
    ).toEqual([]);
  });

  it("matches a single debtor to a single creditor", () => {
    expect(
      simplifyDebts([
        { participantId: 1, netCents: 500 },
        { participantId: 2, netCents: -500 },
      ]),
    ).toEqual([{ fromParticipantId: 2, toParticipantId: 1, amountCents: 500 }]);
  });

  it("minimizes transactions across three parties", () => {
    // 1 is owed 2000 total, 2 owes 500, 3 owes 1500 -> two direct payments
    // to 1, not a 2-then-3 chain.
    const settlements = simplifyDebts([
      { participantId: 1, netCents: 2000 },
      { participantId: 2, netCents: -500 },
      { participantId: 3, netCents: -1500 },
    ]);
    expect(settlements).toEqual([
      { fromParticipantId: 3, toParticipantId: 1, amountCents: 1500 },
      { fromParticipantId: 2, toParticipantId: 1, amountCents: 500 },
    ]);
    const totalPaid = settlements.reduce((s, x) => s + x.amountCents, 0);
    expect(totalPaid).toBe(2000);
  });
});

describe("splitItemizedReceipt", () => {
  it("assigns each single-owner item entirely to its owner, no tax/tip", () => {
    const splits = splitItemizedReceipt(
      [
        { amountCents: 1800, participantIds: [1] },
        { amountCents: 1450, participantIds: [2] },
        { amountCents: 1200, participantIds: [3] },
      ],
      0,
      0,
    );
    expect(splits).toEqual([
      { participantId: 1, amountCents: 1800 },
      { participantId: 2, amountCents: 1450 },
      { participantId: 3, amountCents: 1200 },
    ]);
  });

  it("splits a shared item evenly, remainder-safe", () => {
    const splits = splitItemizedReceipt(
      [{ amountCents: 1001, participantIds: [1, 2] }],
      0,
      0,
    );
    expect(splits).toEqual([
      { participantId: 1, amountCents: 501 },
      { participantId: 2, amountCents: 500 },
    ]);
    expect(splits.reduce((s, x) => s + x.amountCents, 0)).toBe(1001);
  });

  it("prorates tax and tip by each person's item subtotal share", () => {
    const splits = splitItemizedReceipt(
      [
        { amountCents: 3000, participantIds: [1] },
        { amountCents: 1000, participantIds: [2] },
      ],
      200,
      200,
    );
    expect(splits).toEqual([
      { participantId: 1, amountCents: 3300 },
      { participantId: 2, amountCents: 1100 },
    ]);
  });

  it("distributes tax/tip rounding remainder to the largest fractional share", () => {
    const splits = splitItemizedReceipt(
      [
        { amountCents: 100, participantIds: [1] },
        { amountCents: 200, participantIds: [2] },
      ],
      10,
      0,
    );
    // 1 gets 10*100/300 = 3.33 -> floor 3; 2 gets 10*200/300 = 6.67 -> floor
    // 6; the leftover cent goes to 2 (the larger fractional remainder).
    expect(splits).toEqual([
      { participantId: 1, amountCents: 103 },
      { participantId: 2, amountCents: 207 },
    ]);
    expect(splits.reduce((s, x) => s + x.amountCents, 0)).toBe(310);
  });

  it("charges no tax/tip to someone with no items", () => {
    const splits = splitItemizedReceipt(
      [{ amountCents: 1000, participantIds: [1] }],
      100,
      0,
    );
    expect(splits).toEqual([{ participantId: 1, amountCents: 1100 }]);
  });

  it("returns nothing for an empty receipt", () => {
    expect(splitItemizedReceipt([], 100, 50)).toEqual([]);
  });
});

describe("splitItemizedReceipt with a discount", () => {
  it("shares the discount by what each person ordered", () => {
    const splits = splitItemizedReceipt(
      [
        { amountCents: 3_000, participantIds: [0] },
        { amountCents: 1_000, participantIds: [1] },
      ],
      0,
      0,
      400,
    );
    expect(splits).toEqual([
      { participantId: 0, amountCents: 2_700 },
      { participantId: 1, amountCents: 900 },
    ]);
  });
});
