import type { CSSProperties } from "react";
import { PALETTES } from "../lib/palettes";
import { Icon } from "./Icon";

/** Two hands and the ground between them, per palette. */
export function PalettePicker({
  value,
  locked,
  onPick,
}: {
  value: string;
  /** Show a lock on everything but the classic colors. */
  locked: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <div className="swatches" role="group" aria-label="Colors">
      {PALETTES.map((p) => (
        <button
          type="button"
          key={p.id}
          className="swatch"
          aria-pressed={p.id === value}
          aria-label={p.name}
          onClick={() => onPick(p.id)}
          style={{ "--a": p.me, "--b": p.them, "--c": p.go } as CSSProperties}
        >
          <span className="swatch-colors" aria-hidden="true">
            {p.id === value ? (
              <Icon name="check" size={18} />
            ) : (
              locked && p.id !== "classic" && <Icon name="lock" size={16} />
            )}
          </span>
          {p.name}
        </button>
      ))}
    </div>
  );
}
