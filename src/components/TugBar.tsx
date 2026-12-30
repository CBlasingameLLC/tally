import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { tugShare } from "../lib/tug";

interface Props {
  to: string;
  name: string;
  detail: string;
  /** Which way it leans, + = my way. */
  netCents: number;
  /** Nothing between us: shown plain instead of pulled two ways. */
  even?: boolean;
  tag: ReactNode;
  tagNote: string;
}

/** A tab as a tug-of-war: my blue on the left, their orange on the right. */
export function TugBar({ to, name, detail, netCents, even, tag, tagNote }: Props) {
  const words = (
    <>
      <b>{name}</b>
      <span>{detail}</span>
    </>
  );
  return (
    <Link
      className={`tug ${even ? "even" : ""}`}
      to={to}
      style={{ "--share": `${tugShare(netCents) * 100}%` } as CSSProperties}
    >
      <span className="tug-label">{words}</span>
      {!even && (
        <>
          <span className="tug-label tug-mine" aria-hidden="true">
            {words}
          </span>
          <span className="tug-rope" aria-hidden="true" />
        </>
      )}
      <span className="tug-tag">
        <b>{tag}</b>
        {tagNote}
      </span>
    </Link>
  );
}
