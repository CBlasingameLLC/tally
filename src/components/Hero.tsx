import type { ReactNode } from "react";
import { Roll } from "./Roll";

/** Whose color a page takes. Blue is mine, orange is theirs. Put it on the
 *  page's `.app` so its header and hero match. */
export type Tone = "ground" | "me" | "them" | "go";

export const toneClass = (tone: Tone | undefined) => (tone ? `app tone-${tone}` : "app");

/** The page's color for a balance: blue when it leans my way, orange when I
 *  owe, neutral ground when it's even. */
export const balanceTone = (netCents: number): Tone =>
  netCents === 0 ? "ground" : netCents > 0 ? "me" : "them";

interface Props {
  /** The one number (or few words) the page is about. */
  net: string;
  /** Words above it. */
  over?: ReactNode;
  /** Words below it. */
  sub?: ReactNode;
  struck?: boolean;
  children?: ReactNode;
}

/** The big number at the top of a page, in the page's color. */
export function Hero({ net, over, sub, struck, children }: Props) {
  return (
    <section className="hero" data-testid="hero">
      {over && <div className="sub" style={{ marginTop: 0 }}>{over}</div>}
      <div
        className={`net ${/\d/.test(net) ? (net.length > 8 ? "long" : "") : "words"}`}
        style={struck ? { textDecoration: "line-through", opacity: 0.6 } : undefined}
      >
        <Roll text={net} />
      </div>
      {sub && <div className="sub">{sub}</div>}
      {children}
    </section>
  );
}
