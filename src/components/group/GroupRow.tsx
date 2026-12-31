import { Link } from "react-router-dom";
import { ME_ID, type Trip } from "../../db/models";
import { useTripParticipantNets, useUnread } from "../../features/trips/api";
import { formatMoney } from "../../lib/format";
import { isShared } from "../../lib/room";
import { Icon } from "../Icon";

/** A group in a list: what's new in it, and where I stand. */
export function GroupRow({ trip }: { trip: Trip }) {
  const nets = useTripParticipantNets(trip.id);
  const unread = useUnread(trip.id);
  const myNet = nets?.find((n) => n.participantId === ME_ID)?.netCents;
  const count = trip.participantIds.length;
  return (
    <Link className="row" to={`/group/${trip.id}`}>
      <span className="avatar">
        <Icon name="group" size={22} />
      </span>
      <span className="grow">
        <span className="title">{trip.name}</span>
        <br />
        <span className="meta">
          {unread > 0 ? (
            <b className="unread">{unread} new</b>
          ) : (
            <>
              {count} {count === 1 ? "person" : "people"}
              {isShared(trip) && " · shared"}
              {trip.status === "settled" && " · put away"}
            </>
          )}
        </span>
      </span>
      {trip.participantIds.includes(ME_ID) ? (
        <span className={`amount ${!myNet ? "" : myNet > 0 ? "pos" : "neg"}`}>
          {myNet === undefined
            ? "…"
            : myNet === 0
              ? "—"
              : formatMoney(Math.abs(myNet), trip.currency)}
        </span>
      ) : (
        <span className="pill">Not you</span>
      )}
    </Link>
  );
}
