import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { feel } from "../lib/feel";

interface Props<T extends string> {
  label: string;
  value: T | undefined;
  options: readonly { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
}

/** Pick one of a few. The thumb slides to what you tap, or drag it there. */
export function Segmented<T extends string>({ label, value, options, onChange }: Props<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const at = options.findIndex((o) => o.value === value);

  function drag(e: PointerEvent) {
    if (!dragging.current || !ref.current) return;
    const box = ref.current.getBoundingClientRect();
    const over = Math.floor(((e.clientX - box.left) / box.width) * options.length);
    const option = options[Math.min(options.length - 1, Math.max(0, over))];
    if (option.value === value) return;
    feel("select");
    onChange(option.value);
  }

  return (
    <div
      className="segmented"
      role="group"
      aria-label={label}
      ref={ref}
      style={{ "--count": options.length, "--at": at } as CSSProperties}
      onPointerDown={(e) => {
        const button = (e.target as Element).closest("button");
        dragging.current = button?.getAttribute("aria-pressed") === "true";
      }}
      onPointerMove={drag}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
      onPointerLeave={() => (dragging.current = false)}
    >
      {at >= 0 && <span className="segmented-thumb" aria-hidden="true" />}
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          className={option.value === value ? "active" : ""}
          aria-pressed={option.value === value}
          onClick={() => option.value !== value && onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
