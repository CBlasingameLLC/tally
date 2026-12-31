import type { ShareMessage } from "./messages";

/** The pages a link can land on. They're all the same app; what differs is the
 *  picture and title Messages shows for the link (vite.config.ts makes them).
 *  That's as much as a preview can say, because the rest is after the "#",
 *  where no website can see it. */
export const LINK_CARDS = {
  offer: { title: "You've got an offer", art: "shake-dry" },
  deal: { title: "Deal!", art: "shake" },
  answer: { title: "You've got an answer", art: "hands" },
  tab: { title: "News about your tab", art: "hands" },
  receipt: { title: "Who had what?", art: "receipt" },
  connect: { title: "You've got an invite", art: "hands" },
} as const;

export type LinkCard = keyof typeof LINK_CARDS;

export function linkCard(message: ShareMessage): LinkCard {
  switch (message.kind) {
    case "deal":
      return { offer: "offer", accept: "deal", decline: "answer" }[message.action] as LinkCard;
    case "payment":
    case "close":
    case "nudge":
      return "tab";
    case "friend":
    case "trip":
      return "connect";
    case "split":
    case "picks":
      return "receipt";
  }
}
