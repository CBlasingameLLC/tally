import type { BalancePoint } from "../lib/stats";
import { formatDate, formatMoney } from "../lib/format";

interface Props {
  points: BalancePoint[];
  currency: string;
}

const WIDTH = 320;
const HEIGHT = 120;
const PAD_Y = 12;

/**
 * A trend line vs. a zero baseline — the right form for "above/below a
 * baseline over time" (see the dataviz skill's choosing-a-form guidance).
 * Hand-rolled SVG, no charting library: a 2px line, a ~10% wash beneath it,
 * a hairline zero baseline, and a single end marker. Colored by the sign of
 * the *current* (last) value, matching how the summary card above it colors
 * the same number — a line that crosses zero isn't segment-colored, which
 * would need gradients disproportionate to a single small trend chart.
 *
 * Deliberately skips a hover/crosshair layer: this is a mobile-first PWA
 * (hover doesn't really exist on a phone), and the values a crosshair would
 * surface are already readable as plain text — the endpoint label below the
 * chart, and the stat tiles / debt list elsewhere on the same page.
 */
export function BalanceChart({ points, currency }: Props) {
  if (points.length < 2) {
    return (
      <p className="muted" style={{ textAlign: "center", padding: "24px 0" }}>
        Not enough history yet — a trend shows up after a few payments or
        debts over time.
      </p>
    );
  }

  const dates = points.map((p) => p.date);
  const values = points.map((p) => p.netCents);
  const minDate = Math.min(...dates);
  const maxDate = Math.max(...dates);
  const minVal = Math.min(0, ...values);
  const maxVal = Math.max(0, ...values);
  const dateSpan = Math.max(1, maxDate - minDate);
  const valSpan = Math.max(1, maxVal - minVal);

  const x = (d: number) => ((d - minDate) / dateSpan) * WIDTH;
  const y = (v: number) => HEIGHT - PAD_Y - ((v - minVal) / valSpan) * (HEIGHT - 2 * PAD_Y);

  const linePoints = points.map((p) => `${x(p.date)},${y(p.netCents)}`).join(" L ");
  const zeroY = y(0);
  const last = points[points.length - 1];
  const color = last.netCents >= 0 ? "var(--positive)" : "var(--negative)";
  const areaPath = `M ${x(points[0].date)},${zeroY} L ${linePoints} L ${x(last.date)},${zeroY} Z`;

  return (
    <div>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        height={HEIGHT}
        role="img"
        aria-label={`Balance trend, currently ${formatMoney(Math.abs(last.netCents), currency)} ${last.netCents >= 0 ? "owed to you" : "you owe"}`}
      >
        <line
          x1={0}
          y1={zeroY}
          x2={WIDTH}
          y2={zeroY}
          style={{ stroke: "var(--border)" }}
          strokeWidth={1}
        />
        <path d={areaPath} style={{ fill: color, opacity: 0.1 }} stroke="none" />
        <path
          d={`M ${linePoints}`}
          style={{ stroke: color }}
          strokeWidth={2}
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle
          cx={x(last.date)}
          cy={y(last.netCents)}
          r={5}
          style={{ fill: color, stroke: "var(--surface)" }}
          strokeWidth={2}
        />
      </svg>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginTop: 4,
        }}
      >
        <span className="muted" style={{ fontSize: "0.75rem" }}>
          {formatDate(minDate)}
        </span>
        <span className="muted" style={{ fontSize: "0.75rem" }}>
          Now: {formatMoney(Math.abs(last.netCents), currency)}{" "}
          {last.netCents >= 0 ? "owed to you" : "you owe"}
        </span>
      </div>
    </div>
  );
}
