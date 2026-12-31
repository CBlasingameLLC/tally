import { useOutgoing } from "../features/courier";
import { undoFor } from "../features/untold";
import { listNames } from "../lib/format";
import { firstName } from "../lib/who";
import { Icon } from "./Icon";

/** Says my last move is headed to a connected friend, while it can still be
 *  taken back, and then that it got there. */
export function OnItsWay() {
  const { waiting, sending, sentTo } = useOutgoing();
  const names = [...new Set(waiting.map((i) => firstName(i.person.name)))];
  const undos = waiting.flatMap((i) => undoFor(i) ?? []);
  const words =
    names.length > 0
      ? `Sending to ${listNames(names)}`
      : sending
        ? "Sending"
        : sentTo.length > 0
          ? `Sent to ${listNames(sentTo)}`
          : null;
  return (
    <div role="status" className={`on-its-way ${words ? "" : "gone"}`}>
      {words && (
        <>
          {names.length === 0 && !sending && <Icon name="check" size={18} />}
          <span>{words}</span>
          {undos.length > 0 && (
            <button
              type="button"
              data-feel="nope"
              onClick={() => void Promise.all(undos.map((undo) => undo()))}
            >
              Undo
            </button>
          )}
        </>
      )}
    </div>
  );
}
