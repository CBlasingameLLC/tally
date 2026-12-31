import { Link } from "react-router-dom";
import {
  confirmTripSettlement,
  deleteTripSettlement,
  useParticipantOptions,
  useToConfirm,
} from "../../features/trips/api";
import { feel } from "../../lib/feel";
import { formatMoneyBrief } from "../../lib/format";
import { memberFor } from "../../lib/room";
import { callThem } from "./Thread";

const complain = (err: unknown) =>
  alert(err instanceof Error ? err.message : "That didn't work. Try again.");

/** "Gabe says they paid you $40." Only the person who was owed can say so, and
 *  this is where I'm asked. */
export function GotItCards({ tripId }: { tripId?: number }) {
  const waiting = useToConfirm(tripId);
  const options = useParticipantOptions();
  if (!waiting?.length || !options) return null;
  return waiting.map(({ trip, payment }) => {
    const { fromParticipantId: from, by } = payment;
    const payer = callThem(from, options);
    const amount = formatMoneyBrief(payment.amountCents, trip.currency);
    const teller = trip.members?.find((m) => m.mid === by)?.participantId;
    const said = by === memberFor(trip, from)?.mid || teller === undefined;
    return (
      <section className="untold" key={payment.id}>
        <h2>
          {said ? `${payer} says they paid you ${amount}` : `Did ${payer} pay you ${amount}?`}
        </h2>
        <p>
          {!said && `${callThem(teller!, options)} put it down. `}
          {tripId === undefined && (
            <>
              It's for <Link to={`/group/${trip.id}`}>{trip.name}</Link>.{" "}
            </>
          )}
          It counts once you say it reached you.
        </p>
        <div className="btn-row">
          <button
            className="btn ink"
            data-feel="none"
            onClick={() =>
              confirmTripSettlement(payment.id!).then(() => feel("paid"), complain)
            }
          >
            Got it
          </button>
          <button
            className="btn paper"
            data-feel="nope"
            onClick={() => deleteTripSettlement(payment.id!).catch(complain)}
          >
            Not yet
          </button>
        </div>
      </section>
    );
  });
}
