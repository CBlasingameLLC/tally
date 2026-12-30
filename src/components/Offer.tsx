import type { DealRound } from "../db/models";
import { describeExtras } from "../lib/deal";
import { formatMoneyBrief } from "../lib/format";

type Round = Pick<DealRound, "terms" | "note">;

/** One person's latest offer, big enough to argue about. */
export function Offer({ round, before }: { round: Round; before?: Round }) {
  const { terms } = round;
  const amount = formatMoneyBrief(terms.amountCents, terms.currency);
  const was = before && formatMoneyBrief(before.terms.amountCents, before.terms.currency);
  return (
    <div className="offer">
      <div className={`ask ${amount.length > 6 ? "long" : ""}`}>{amount}</div>
      {was && was !== amount && <s aria-label={`was ${was}`}>{was}</s>}
      <ul>
        {describeExtras(terms).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {round.note && <p className="say">{round.note}</p>}
    </div>
  );
}
