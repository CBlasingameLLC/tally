// Prewritten "hey, you owe me" messages. Pure text; the person always sees the
// message and sends it themselves.

export type NudgeTone = "sweet" | "silly" | "straight";

export const NUDGE_TONES: { tone: NudgeTone; label: string }[] = [
  { tone: "sweet", label: "Sweet" },
  { tone: "silly", label: "Silly" },
  { tone: "straight", label: "Straight" },
];

interface NudgeParts {
  name: string;
  amount: string;
  /** " for tacos", or "" when the debt has no description. */
  what: string;
}

const TEMPLATES: Record<NudgeTone, ((p: NudgeParts) => string)[]> = {
  sweet: [
    ({ name, amount, what }) =>
      `Hey ${name}! No rush at all, but whenever you get a sec it's ${amount}${what} 💛`,
    ({ name, amount, what }) =>
      `Hi ${name}, tiny reminder about the ${amount}${what}. Thank you!!`,
    ({ name, amount, what }) =>
      `${name}! Settling up my tabs and yours is ${amount}${what}. Whenever works 🙂`,
  ],
  silly: [
    ({ name, amount, what }) =>
      `${name}. My wallet asked about you. It misses the ${amount}${what} 🥲`,
    ({ name, amount, what }) =>
      `Breaking news: local legend ${name} still holding ${amount}${what}. More at 11.`,
    ({ name, amount, what }) =>
      `Roses are red. ${name}, it's true: ${amount}${what} is currently with you 🌹`,
  ],
  straight: [
    ({ name, amount, what }) => `Hey ${name}, you owe me ${amount}${what}. Can you send it?`,
    ({ name, amount, what }) => `${name}, still open on our tab: ${amount}${what}.`,
  ],
};

export function nudgeCount(tone: NudgeTone): number {
  return TEMPLATES[tone].length;
}

export function buildNudge(input: {
  name: string;
  amount: string;
  description?: string;
  tone: NudgeTone;
  /** Which wording to use; wraps around, so "another one" can just add 1. */
  variant: number;
  payLines: string[];
}): string {
  const templates = TEMPLATES[input.tone];
  const text = templates[input.variant % templates.length]({
    name: input.name,
    amount: input.amount,
    what: input.description ? ` for ${input.description}` : "",
  });
  return [text, ...input.payLines].join("\n");
}
