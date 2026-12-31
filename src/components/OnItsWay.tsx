import { useOutgoing } from "../features/courier";
import { listNames } from "../lib/format";
import { Icon } from "./Icon";

/** Says my last move is headed to a connected friend or a group, while it can
 *  still be taken back, and then that it got there. */
export function OnItsWay() {
  const { waiting, sending, sentTo } = useOutgoing();
  const names = [...new Set(waiting.filter((p) => !p.quiet).map((p) => p.to))];
  const undos = waiting.flatMap((p) => p.undo ?? []);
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
