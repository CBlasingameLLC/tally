import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { motionOk } from "../lib/feel";

export function Arrow({ open }: { open: boolean }) {
  return (
    <span className={`arrow${open ? " up" : ""}`} aria-hidden="true">
      ▾
    </span>
  );
}

/** Slides its contents open and shut. They stay mounted until it has closed. */
export function FoldBody({ open, children }: { open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const body = useRef<HTMLDivElement>(null);
  const moving = useRef<Animation>();
  if (open && !shown) setShown(true);

  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    if (!motionOk()) {
      if (!open) setShown(false);
      return;
    }
    const full = el.scrollHeight;
    // Tapped again halfway through: carry on from where it is.
    const from = moving.current ? el.clientHeight : open ? 0 : full;
    moving.current?.cancel();
    const slide = el.animate(
      [
        { height: `${from}px`, opacity: open ? 0 : 1 },
        { height: `${open ? full : 0}px`, opacity: open ? 1 : 0 },
      ],
      { duration: 260, easing: "cubic-bezier(0.3, 1, 0.4, 1)", fill: open ? "none" : "forwards" },
    );
    moving.current = slide;
    slide.onfinish = () => {
      moving.current = undefined;
      if (!open) setShown(false);
    };
  }, [open, shown]);

  return shown ? (
    <div ref={body} className="fold-body">
      {children}
    </div>
  ) : null;
}

/** A line that opens to show more. */
export default function Fold({
  label,
  aside,
  onOpen,
  children,
}: {
  label: ReactNode;
  aside?: ReactNode;
  /** The first chance to load what's inside. */
  onOpen?: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="fold"
        aria-expanded={open}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
      >
        <span className="grow">
          {label} {aside && <Arrow open={open} />}
        </span>
        {aside ?? <Arrow open={open} />}
      </button>
      <FoldBody open={open}>{children}</FoldBody>
    </>
  );
}
