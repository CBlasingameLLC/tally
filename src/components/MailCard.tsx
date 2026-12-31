import { useNavigate } from "react-router-dom";
import { db } from "../db/db";
import type { Mail, Person } from "../db/models";
import { disconnect, mailPath, useMail, yesItsThem } from "../features/mail";
import { usePeople } from "../features/people/api";
import { collectRooms } from "../features/trips/shared";
import { mailLine } from "../lib/mailLine";
import { decodeMessage } from "../lib/messages";
import { smooth } from "../lib/smooth";
import { firstName } from "../lib/who";
import { Icon } from "./Icon";

const drop = (mail: Mail) => db.mail.delete(mail.id!);

/** What connected friends have sent that I haven't seen to. */
export function MailSection({ personId }: { personId?: number }) {
  const mail = useMail(personId);
  const people = usePeople();
  if (!mail || !people || mail.length === 0) return null;
  return (
    <div className="list" ref={smooth}>
      {mail.map((m) => {
        const person = people.find((p) => p.id === m.personId);
        return person && <MailCard key={m.id} mail={m} person={person} />;
      })}
    </div>
  );
}

function MailCard({ mail, person }: { mail: Mail; person: Person }) {
  const navigate = useNavigate();
  const message = decodeMessage(mail.code);
  const name = firstName(person.name);

  if (message?.kind === "friend" && mail.path === undefined) {
    return (
      <section className="untold">
        <h2>
          Is {message.from.name} really {name}?
        </h2>
        <p>
          {message.from.name} took the invite you made for {name}. If that isn't {name}, nothing
          they send gets in.
        </p>
        <div className="btn-row">
          <button className="btn ink" data-feel="nope" onClick={() => disconnect(person.id!)}>
            Not {name}
          </button>
          <button
            className="btn paper"
            data-feel="deal"
            onClick={() =>
              // They may be waiting to get into a group of mine.
              yesItsThem(mail).then(collectRooms, (err) =>
                alert(err instanceof Error ? err.message : "That didn't work. Try again."),
              )
            }
          >
            Yes, that's {name}
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="mail">
      <button
        type="button"
        className="mail-open"
        disabled={!message}
        onClick={() => {
          // News has been seen; anything else stays until it's been answered.
          if (mail.path !== undefined) void drop(mail);
          navigate(mailPath(mail));
        }}
      >
        <b>{name}</b>
        <span>
          {message ? mailLine(message) : "Sent something this version can't open. Update the app."}
        </span>
      </button>
      <button type="button" className="mail-close" aria-label={`Clear this from ${name}`} onClick={() => drop(mail)}>
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}
