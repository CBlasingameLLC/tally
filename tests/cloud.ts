// A pretend iCloud, following the rules App/Mailbox.swift relies on: an inbox
// belongs to one account, takes mail from whoever was let in, and an invite is
// good for one account only. A trip's room works the same, except that everyone
// who's been let in reads it too, and iCloud says who left what and when.

import type { Mailbox, RoomLetter, Rooms } from "../src/lib/platform";

interface Inbox {
  owner: string;
  name: string;
  link: string;
  /** Who's been let in. */
  guest?: string;
  mail: { uid: string; code: string; line: string }[];
}

interface Room {
  owner: string;
  /** What each person in it calls it. */
  names: Map<string, string>;
  /** Everyone let in, by the link that did it. */
  keys: Map<string, string | undefined>;
  letters: (RoomLetter & { by: string; at: number })[];
}

export class Cloud {
  private inboxes = new Map<string, Inbox>();
  private rooms = new Map<string, Room>();
  /** iCloud's own clock. It never says the same time twice. */
  private clock = Date.now();
  private count = 0;
  /** Nobody can reach it, as on a plane. */
  down = false;
  /** Every alert that went off, as the phone would show it. */
  alerts: { on: string; title: string; body: string }[] = [];

  private check() {
    if (this.down) throw new Error("There's no connection right now.");
  }

  inboxesOf(owner: string): string[] {
    return [...this.inboxes].filter(([, i]) => i.owner === owner).map(([name]) => name);
  }

  /** iCloud, as seen by one account. */
  as(account: string): Mailbox {
    return {
      open: async ({ inbox, name }) => {
        this.check();
        const link = `https://www.icloud.com/share/0${++this.count}#${inbox}`;
        this.inboxes.set(inbox, { owner: account, name, link, mail: [] });
        return link;
      },
      join: async (link) => {
        this.check();
        for (const [name, room] of this.rooms) {
          if (!room.keys.has(link)) continue;
          if ((room.keys.get(link) ?? account) !== account || room.owner === account) break;
          room.keys.set(link, account);
          return `${name}|${room.owner}`;
        }
        const [name, inbox] = [...this.inboxes].find(([, i]) => i.link === link) ?? [];
        if (!inbox || (inbox.guest ?? account) !== account || inbox.owner === account) {
          throw new Error("That invite's been used, or it was taken back.");
        }
        inbox.guest = account;
        return `${name}|${inbox.owner}`;
      },
      send: async ({ outbox, code, line }) => {
        this.check();
        const inbox = this.inboxes.get(outbox.split("|")[0]);
        if (inbox?.guest !== account) return false;
        inbox.mail.push({ uid: `mail-${++this.count}`, code, line });
        this.alerts.push({ on: inbox.owner, title: inbox.name, body: line });
        return true;
      },
      read: async (asked) => {
        this.check();
        const mine = (name: string) => {
          const inbox = this.inboxes.get(name);
          return inbox?.owner === account ? inbox : undefined;
        };
        return {
          mail: asked.flatMap(({ inbox }) =>
            (mine(inbox)?.mail ?? []).map(({ uid, code }) => ({ uid, inbox, code })),
          ),
          gone: asked.filter(({ inbox }) => !mine(inbox)).map((a) => a.inbox),
        };
      },
      clear: async (name, uids) => {
        this.check();
        const inbox = this.inboxes.get(name)!;
        inbox.mail = inbox.mail.filter((m) => !uids.includes(m.uid));
      },
      close: async ({ inbox, outbox }) => {
        this.check();
        if (inbox) this.inboxes.delete(inbox);
        const theirs = outbox && this.inboxes.get(outbox.split("|")[0]);
        if (theirs && theirs.guest === account) theirs.guest = "nobody";
      },
      alerts: async () => "on",
      askForAlerts: async () => {},
    };
  }

  /** The rooms one account can go into, its own and everyone else's. */
  roomsFor(account: string): Rooms {
    const find = (room: string): Room | undefined => {
      this.check();
      const [name, owner = account] = room.split("|");
      const it = this.rooms.get(name);
      if (it?.owner !== owner) return undefined;
      return owner === account || [...it.keys.values()].includes(account) ? it : undefined;
    };
    return {
      open: async ({ room, name }) => {
        this.check();
        this.rooms.set(room, {
          owner: account,
          names: new Map([[account, name]]),
          keys: new Map(),
          letters: [],
        });
      },
      letIn: async (room) => {
        const link = `https://www.icloud.com/share/0${++this.count}#${room}`;
        find(room)!.keys.set(link, undefined);
        return { link, guest: link };
      },
      shutOut: async ({ room, guest }) => {
        find(room)?.keys.delete(guest);
      },
      post: async (room, letters) => {
        const it = find(room);
        if (!it) return null;
        const sent: Record<string, number> = {};
        for (const letter of letters) {
          const there = it.letters.find((l) => l.key === letter.key);
          if (!there) {
            this.clock = Math.max(this.clock + 1, Date.now());
            it.letters.push({ ...letter, by: account, at: this.clock });
            const others = [it.owner, ...it.keys.values()].filter((a) => a && a !== account);
            for (const on of letter.line ? others : []) {
              this.alerts.push({ on: on!, title: it.names.get(on!) ?? "", body: letter.line! });
            }
          }
          sent[letter.key] = there?.at ?? this.clock;
        }
        return sent;
      },
      read: async (asked) => {
        this.check();
        return asked.map(({ room, name, since }) => {
          const it = find(room);
          if (!it) return { room, letters: [], gone: true };
          it.names.set(account, name);
          const letters = it.letters
            .slice(Number(since ?? 0))
            .map(({ key, code, by, at }) => ({ key, code, by: by === account ? "me" : by, at }));
          // iCloud hands them over in no particular order.
          return { room, letters: letters.reverse(), since: String(it.letters.length) };
        });
      },
      close: async (room) => {
        this.check();
        const [name, owner] = room.split("|");
        if (!owner) this.rooms.delete(name);
        else {
          const keys = this.rooms.get(name)?.keys;
          for (const [link, guest] of keys ?? []) if (guest === account) keys!.delete(link);
        }
      },
    };
  }
}
