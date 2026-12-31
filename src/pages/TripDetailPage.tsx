import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { ExpenseDetails, PaymentDetails } from "../components/group/Details";
import { ExpenseSheet } from "../components/group/ExpenseSheet";
import { GotItCards } from "../components/group/GotIt";
import { GroupSheet } from "../components/group/GroupSheet";
import { MemberSheet, PeopleStrip } from "../components/group/People";
import { SettleSheet, SquareUp } from "../components/group/Settle";
import { SharingCard } from "../components/group/ShareGroup";
import { Thread } from "../components/group/Thread";
import { Header } from "../components/Header";
import { balanceTone, Hero, toneClass } from "../components/Hero";
import { Icon } from "../components/Icon";
import { ME_ID, type Trip, type TripExpense } from "../db/models";
import { usePeople } from "../features/people/api";
import {
  markTripSeen,
  setTripStatus,
  useParticipantOptions,
  useTrip,
  useTripExpenses,
  useTripParticipantNets,
  useTripSettlements,
} from "../features/trips/api";
import { collectRooms } from "../features/trips/shared";
import { QUICK_KINDS, type ExpenseKind } from "../lib/expenseKind";
import { feel } from "../lib/feel";
import { formatMoney } from "../lib/format";
import { isShared, settleUp } from "../lib/room";
import type { SuggestedSettlement } from "../lib/tripSplit";

/** What's open over the page. */
type Sheet =
  | { kind: "group" }
  | { kind: "add"; as?: ExpenseKind }
  | { kind: "edit"; expense: TripExpense }
  | { kind: "expense"; id: number }
  | { kind: "payment"; id: number }
  | { kind: "member"; id: number }
  | { kind: "settle"; settling?: SuggestedSettlement };

/** How often to look for what the others are adding while I'm watching. An
 *  alert usually beats it here. */
const LOOK_MS = 15_000;

function useLiveRoom(trip: Trip | undefined): void {
  const shared = isShared(trip);
  useEffect(() => {
    if (!shared) return;
    const look = () => {
      if (document.visibilityState === "visible") void collectRooms();
    };
    look();
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [shared]);
}

export function TripDetailPage() {
  const { id } = useParams();
  const tripId = id ? Number(id) : undefined;
  const trip = useTrip(tripId);
  const expenses = useTripExpenses(tripId);
  const payments = useTripSettlements(tripId);
  const nets = useTripParticipantNets(tripId);
  const options = useParticipantOptions();
  const people = usePeople();
  const [sheet, setSheet] = useState<Sheet>();
  const [seenBefore, setSeenBefore] = useState<number>();
  const suggested = useMemo(() => (trip && nets ? settleUp(trip, nets) : []), [trip, nets]);
  useLiveRoom(trip);

  // Seen as soon as it's on the screen, but still marked as new while I'm here.
  useEffect(() => {
    if (!trip || !expenses || !payments) return;
    if (seenBefore === undefined) setSeenBefore(trip.seenAt ?? 0);
    const seen = () => {
      if (document.visibilityState === "visible") {
        void markTripSeen(trip, [...expenses, ...payments]);
      }
    };
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [trip, expenses, payments]);

  // Together, so nothing jumps around as each of them arrives.
  if (!trip || !expenses || !payments || !nets || !options) return null;

  const { currency } = trip;
  const isIn = trip.participantIds.includes(ME_ID);
  const myNet = nets.find((n) => n.participantId === ME_ID)?.netCents ?? 0;
  const spent = expenses.reduce((sum, e) => sum + e.totalCents, 0);
  const empty = expenses.length === 0 && payments.length === 0;
  const even = !empty && nets.every((n) => n.netCents === 0);
  const active = trip.status === "active";
  const close = () => setSheet(undefined);
  // The one that's open, as it is now: a friend may change it while I look.
  const opened =
    sheet?.kind === "expense"
      ? { expense: expenses.find((e) => e.id === sheet.id) }
      : sheet?.kind === "payment"
        ? { payment: payments.find((p) => p.id === sheet.id) }
        : {};

  return (
    <div className={toneClass(isIn ? balanceTone(myNet) : "ground")}>
      <Header
        title={trip.name}
        back
        right={
          <button className="btn ghost" onClick={() => setSheet({ kind: "group" })}>
            Edit
          </button>
        }
      />
      <main className="app-main with-dock">
        <Hero
          net={
            !isIn
              ? formatMoney(spent, currency)
              : myNet === 0
                ? "All even"
                : formatMoney(Math.abs(myNet), currency)
          }
          sub={
            !isIn
              ? "spent in all. You're not in this one."
              : myNet === 0
                ? empty
                  ? "Nothing's been added yet"
                  : "You're settled up here"
                : myNet > 0
                  ? "owed to you here"
                  : "is what you owe here"
          }
        >
          {(!active || (isIn && !empty)) && (
            <div className="hero-pills">
              {!active && <span>Put away</span>}
              {isIn && !empty && <span>{formatMoney(spent, currency)} spent in all</span>}
            </div>
          )}
        </Hero>

        <GotItCards tripId={trip.id!} />

        <PeopleStrip
          trip={trip}
          nets={nets}
          options={options}
          people={people}
          onOpen={(member) => setSheet({ kind: "member", id: member })}
        />

        <SharingCard trip={trip} />

        <SquareUp
          trip={trip}
          suggested={suggested}
          options={options}
          onSettle={(settling) => setSheet({ kind: "settle", settling })}
        />

        {even && active && (
          <section className="card connect">
            <h2>Everybody's even</h2>
            <p className="hint">Done with this one? Put it away. You can always bring it back.</p>
            <button
              className="btn block"
              data-feel="none"
              onClick={() => {
                feel("deal");
                void setTripStatus(trip.id!, "settled");
              }}
            >
              Put it away
            </button>
          </section>
        )}

        {empty ? (
          <p className="hint" style={{ textAlign: "center", fontSize: "1rem", padding: "10px 24px" }}>
            Who got the first ride? Tap below, type what it cost, and it's split.
          </p>
        ) : (
          <Thread
            trip={trip}
            expenses={expenses}
            payments={payments}
            options={options}
            seenBefore={seenBefore ?? trip.seenAt ?? 0}
            onOpen={(item) =>
              setSheet(
                "expense" in item
                  ? { kind: "expense", id: item.expense.id! }
                  : { kind: "payment", id: item.payment.id! },
              )
            }
            onEdit={(expense) => setSheet({ kind: "edit", expense })}
          />
        )}
      </main>

      <div className="dock quick" role="group" aria-label="Add something">
        <button className="btn primary" onClick={() => setSheet({ kind: "add" })}>
          <Icon name="plus" size={24} />
          Add
        </button>
        {QUICK_KINDS.map((kind) => (
          <button
            key={kind.label}
            className="btn"
            onClick={() => setSheet({ kind: "add", as: kind })}
          >
            <Icon name={kind.icon} size={24} />
            {kind.label}
          </button>
        ))}
      </div>

      {(sheet?.kind === "add" || sheet?.kind === "edit") && (
        <ExpenseSheet
          key={sheet.kind}
          trip={trip}
          options={options}
          kind={sheet.kind === "add" ? sheet.as : undefined}
          expense={sheet.kind === "edit" ? sheet.expense : undefined}
          onClose={close}
        />
      )}
      {opened.expense && (
        <ExpenseDetails
          trip={trip}
          expense={opened.expense}
          options={options}
          onEdit={() => setSheet({ kind: "edit", expense: opened.expense! })}
          onClose={close}
        />
      )}
      {opened.payment && (
        <PaymentDetails trip={trip} payment={opened.payment} options={options} onClose={close} />
      )}
      {sheet?.kind === "member" && (
        <MemberSheet
          trip={trip}
          participantId={sheet.id}
          netCents={nets.find((n) => n.participantId === sheet.id)?.netCents ?? 0}
          expenses={expenses}
          payments={payments}
          options={options}
          onClose={close}
        />
      )}
      {sheet?.kind === "settle" && (
        <SettleSheet trip={trip} settling={sheet.settling} options={options} onClose={close} />
      )}
      {sheet?.kind === "group" && (
        <GroupSheet
          trip={trip}
          netCents={myNet}
          options={options}
          onRecord={() => setSheet({ kind: "settle" })}
          onClose={close}
        />
      )}
    </div>
  );
}
