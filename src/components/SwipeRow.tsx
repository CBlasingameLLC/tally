import { useEffect, useRef, type ReactNode } from "react";
import { feel } from "../lib/feel";
import { trackPan } from "../lib/pan";
import { Icon, type IconName } from "./Icon";

export interface SwipeAction {
  label: string;
  icon: IconName;
  tone?: "go" | "me" | "danger";
  onAction: () => void;
}

export const deleteAction = (onDelete: () => void): SwipeAction => ({
  label: "Delete",
  icon: "trash",
  tone: "danger",
  onAction: () => {
    feel("trash");
    onDelete();
  },
});

const ACTION_WIDTH = 82;

/** The row that's open, so opening another (or tapping away) closes it. */
let closeOpen: (() => void) | undefined;

/**
 * Swipe a row left for quick actions. They're a shortcut, never the only way:
 * everything here can also be done from the row or the page it opens.
 */
export function SwipeRow({ actions, children }: { actions: SwipeAction[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const width = actions.length * ACTION_WIDTH;

  useEffect(() => {
    const el = front.current!;
    const box = ref.current!;
    if (width === 0) return;
    let open = false;
    let ticked = false;

    const settle = (to: boolean) => {
      open = to;
      el.style.transition = "";
      el.style.transform = to ? `translateX(${-width}px)` : "";
      box.classList.toggle("open", to);
      if (to) {
        if (closeOpen !== close) closeOpen?.();
        closeOpen = close;
      } else if (closeOpen === close) closeOpen = undefined;
    };
    const close = () => settle(false);

    const stop = trackPan(el, {
      onMove: (dx) => {
        const x = Math.min(0, dx - (open ? width : 0));
        // Past the last button it drags like it's on a rubber band.
        const shown = x < -width ? -width + (x + width) * 0.25 : x;
        el.style.transition = "none";
        el.style.transform = `translateX(${shown}px)`;
        box.classList.add("open");
        const past = shown < -width / 2;
        if (past !== ticked) {
          ticked = past;
          feel("select");
        }
      },
      onEnd: (dx, speed) => {
        const x = dx - (open ? width : 0);
        const to = speed < -0.4 ? true : speed > 0.4 ? false : x < -width / 2;
        ticked = to;
        settle(to);
      },
    });
    // Any touch elsewhere puts it back, and doesn't press what's under it here.
    const away = (e: Event) => {
      if (!open || !(e.target instanceof Node)) return;
      if (!box.contains(e.target)) close();
      else if (el.contains(e.target) && e.type === "click") {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("touchstart", away, { passive: true });
    box.addEventListener("click", away, true);
    return () => {
      stop();
      document.removeEventListener("touchstart", away);
      box.removeEventListener("click", away, true);
      if (closeOpen === close) closeOpen = undefined;
    };
  }, [width]);

  return (
    <div className="swipe" ref={ref}>
      <div className="swipe-actions" aria-hidden="true">
        {actions.map((action) => (
          <button
            type="button"
            key={action.label}
            tabIndex={-1}
            className={`swipe-action ${action.tone ?? ""}`}
            onClick={() => {
              closeOpen?.();
              action.onAction();
            }}
          >
            <Icon name={action.icon} size={22} />
            {action.label}
          </button>
        ))}
      </div>
      <div className="swipe-front" ref={front}>
        {children}
      </div>
    </div>
  );
}
