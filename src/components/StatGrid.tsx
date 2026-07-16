import type { LifetimeTotals } from "../lib/stats";
import { formatMoney } from "../lib/format";

interface Props {
  totals: LifetimeTotals;
  currency: string;
}

/** Lifetime-activity stat tiles: lent / borrowed / repaid / forgiven. Reuses
 *  the existing .summary-split tile styling (Home's "Owed to you / You owe"
 *  card) rather than inventing new stat-tile CSS. */
export function StatGrid({ totals, currency }: Props) {
  const tiles: { label: string; valueCents: number }[] = [
    { label: "Lent", valueCents: totals.lentCents },
    { label: "Borrowed", valueCents: totals.borrowedCents },
    { label: "Repaid", valueCents: totals.repaidCents },
    { label: "Forgiven", valueCents: totals.forgivenCents },
  ];

  return (
    <div className="summary-split" style={{ flexWrap: "wrap" }}>
      {tiles.map((tile) => (
        <div key={tile.label} style={{ flex: "1 1 40%" }}>
          <div className="label">{tile.label}</div>
          <div className="value">{formatMoney(tile.valueCents, currency)}</div>
        </div>
      ))}
    </div>
  );
}
