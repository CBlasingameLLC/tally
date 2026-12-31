// A pretend iCloud, following the rules App/Mailbox.swift relies on: an inbox
// belongs to one account, takes mail from whoever was let in, and an invite is
// good for one account only.

import type { Mailbox } from "../src/lib/platform";

interface Inbox {
  owner: string;
  name: string;
  link: string;
  /** Who's been let in. */
  guest?: string;
  mail: { uid: string; code: string; line: string }[];
}

export class Cloud {
  private inboxes = new Map<string, Inbox>();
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
}
