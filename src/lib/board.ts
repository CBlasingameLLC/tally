// What the widgets show. The app works it all out and leaves it in the shared
// folder; Swift (native/ios/App/Widgets) only draws it. Every amount and every
// sentence is already written here, so there's one place that knows about money.

import type { Debt, Favor } from "../db/models";
import { formatMoney, formatMoneyBrief } from "./format";
import { PALETTES } from "./palettes";
import { tugShare } from "./tug";
import { firstName } from "./who";

export interface Board {
  colors: {
    me: string;
    meTint: string;
    them: string;
    themText: string;
    themLit: string;
    go: string;
    /** Which of the drawings goes with them: a palette's id. */
    art: string;
  };
  total: {
    /** "Friends owe you, all told" */
    over: string;
    /** The same with less room: "They owe you" */
    overShort: string;
    amount: string;
    lean: Lean;
    /** How much of the tug bar is mine, 0 to 1. */
    share: number;
  };
  /** Friends with something on the tab, biggest first. */
  tabs: BoardRow[];
  /** What's still up in the air, my move first. */
  waiting: BoardRow[];
  /** Everyone, for the widget that follows one friend. */
  friends: (BoardRow & { id: number })[];
  /** The Lock Screen, which other people can see. */
  lock: {
    /** "Friends owe you $548", or without the amount. */
    line: string;
    /** "+$548", only if amounts are allowed there. */
    score?: string;
    /** "Next: Priya, $60", or without the amount. */
    next?: string;
    /** Amounts elsewhere can be read while it's locked, too. */
    hideAmounts: boolean;
  };
}

/** Whose way it leans, which picks the color. */
type Lean = "me" | "them" | "even";

export interface BoardRow {
  title: string;
  detail: string;
  /** The detail where there's no room for all of it. */
  brief?: string;
  amount: string;
  /** Under the amount: "owes you", "Your move". */
  note: string;
  lean: Lean;
  /** Someone's waiting on me. */
  mine?: boolean;
  /** Where tapping it goes in the app. */
  path: string;
}

export interface FriendTab {
  id: number;
  name: string;
  nets: { currency: string; netCents: number }[];
  about: string;
}

export interface OpenItem {
  name: string;
  /** "Wants to borrow" */
  doing: string;
  /** "concert tickets" */
  about?: string;
  amountCents: number;
  currency: string;
  note: string;
  mine: boolean;
  path: string;
  at: number;
}

/** What someone's tab is about, in a few words. */
export function tabAbout(debts: Debt[], favors: Favor[]): string {
  const about = debts
    .filter((d) => d.status === "open" && d.description)
    .map((d) => d.description!);
  const owed = favors.filter((f) => f.doneAt === undefined).map((f) => f.what);
  return [...new Set([...about, ...owed])].join(", ");
}

const leanOf = (cents: number): Lean => (cents === 0 ? "even" : cents > 0 ? "me" : "them");

/** A list this long never fits, but how many there are still matters. */
const MOST = 12;

export function makeBoard({
  net,
  currency,
  friends,
  open,
  palette,
  lockAmounts,
}: {
  /** Everything put together, in the main currency. */
  net: number;
  currency: string;
  friends: FriendTab[];
  open: OpenItem[];
  /** Only one they own. */
  palette?: string;
  lockAmounts: boolean;
}): Board {
  const p = PALETTES.find((each) => each.id === palette) ?? PALETTES[0];
  const row = (friend: FriendTab, { currency, netCents }: FriendTab["nets"][number]): BoardRow => ({
    title: friend.name,
    detail: friend.about || (netCents === 0 ? "Nothing between you" : "Your tab"),
    amount: netCents === 0 ? "Even" : formatMoneyBrief(Math.abs(netCents), currency),
    note: netCents === 0 ? "all square" : netCents > 0 ? "owes you" : "you owe",
    lean: leanOf(netCents),
    path: `person/${friend.id}`,
  });

  const waiting = [...open]
    .sort((a, b) => Number(b.mine) - Number(a.mine) || b.at - a.at)
    .map(
      (item): BoardRow => ({
        title: item.name,
        detail: item.about ? `${item.doing}: ${item.about}` : item.doing,
        brief: item.doing,
        amount: formatMoneyBrief(item.amountCents, item.currency),
        note: item.note,
        lean: "even",
        mine: item.mine,
        path: item.path,
      }),
    );

  const amount = formatMoneyBrief(Math.abs(net), currency);
  const owed = net > 0 ? "Friends owe you" : "You owe";
  const next = waiting[0];
  return {
    colors: {
      me: p.me,
      meTint: p.meTint,
      them: p.them,
      themText: p.themText,
      themLit: p.themLit,
      go: p.go,
      art: p.id,
    },
    total: {
      over: net === 0 ? "Nobody owes anybody" : `${owed}, all told`,
      overShort: net === 0 ? "On the tab" : net > 0 ? "They owe you" : "You owe",
      amount: net === 0 ? "All even" : formatMoney(Math.abs(net), currency),
      lean: leanOf(net),
      share: Math.round(tugShare(net) * 1000) / 1000,
    },
    tabs: friends
      .flatMap((f) => f.nets.filter((n) => n.netCents !== 0).map((n) => ({ f, n })))
      .sort((a, b) => Math.abs(b.n.netCents) - Math.abs(a.n.netCents))
      .slice(0, MOST)
      .map(({ f, n }) => row(f, n)),
    waiting: waiting.slice(0, MOST),
    friends: friends.map((f) => ({ ...row(f, f.nets[0]), id: f.id })),
    lock: {
      line: net === 0 ? "All even" : lockAmounts ? `${owed} ${amount}` : owed,
      score: lockAmounts && net !== 0 ? roundScore(net, currency) : undefined,
      next: next && `Next: ${firstName(next.title)}${lockAmounts ? `, ${next.amount}` : ""}`,
      hideAmounts: !lockAmounts,
    },
  };
}

/** "+$548" or "−$1.2K": all that fits in a circle the size of a thumb. */
function roundScore(cents: number, currency: string): string {
  const size = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: Math.abs(cents) >= 100_000 ? 1 : 0,
  }).format(Math.abs(cents) / 100);
  return (cents > 0 ? "+" : "−") + size;
}
