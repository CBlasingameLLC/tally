import type { Sender } from "../lib/messages";
import { firstName, sameFirstName } from "../lib/who";
import { Art } from "./Art";

/** Asked before anything from an unfamiliar phone counts, about something I
 *  have going with one friend. */
export function IsItThem({
  friend,
  from,
  about,
  isAnswer,
  onNo,
  onYes,
}: {
  friend: string;
  from: Sender;
  /** What I have going with them, as a sentence. */
  about: string;
  /** Answering an offer of mine, which stays open if it isn't them. */
  isAnswer: boolean;
  onNo: () => void;
  onYes: () => void;
}) {
  const name = firstName(friend);
  const thing = isAnswer ? "answer" : "message";
  return (
    <div className="who">
      <Art name="hands" className="faded" />
      <h2>
        {sameFirstName(friend, from.name)
          ? `Is this really ${name}?`
          : `Is ${from.name} really ${name}?`}
      </h2>
      <p>
        {about}{" "}
        {sameFirstName(friend, from.name)
          ? `This ${thing} came from a different phone than ${name}'s last one.`
          : `This ${thing} came from a phone that calls itself ${from.name}.`}
      </p>
      <p className="hint">
        If it isn't {name}, this {thing} gets thrown out and{" "}
        {isAnswer ? "your offer stays open" : "nothing changes"}.
      </p>
      <div className="stack">
        <button className="btn ink block" data-feel="nope" onClick={onNo}>
          Not {name}, throw it out
        </button>
        <button className="btn block" onClick={onYes}>
          Yes, that's {name}
        </button>
      </div>
    </div>
  );
}
