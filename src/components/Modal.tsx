import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { feel, motionOk } from "../lib/feel";
import { Icon } from "./Icon";

interface ModalProps {
  title: string;
  /** Leave out for a modal that has to be answered. */
  onClose?: () => void;
  children: ReactNode;
}

const SPRING = "cubic-bezier(0.3, 1.25, 0.5, 1)";

/** Set while one sheet is being swapped for another, so the page behind them
 *  stays dim instead of blinking. */
let swapping = false;

/**
 * A copy of the sheet slides away after the real one is gone. The screens that
 * show a sheet just stop showing it, and don't have to wait for it to leave.
 */
function slideAway(backdrop: HTMLElement): void {
  const ghost = backdrop.cloneNode(true) as HTMLElement;
  // A copied page forgets what was typed and how far it was scrolled.
  const typed = backdrop.querySelectorAll<HTMLInputElement>("input, textarea, select");
  ghost.querySelectorAll<HTMLInputElement>("input, textarea, select").forEach((field, i) => {
    if (field.type !== "file") field.value = typed[i].value;
  });
  const scrolled = backdrop.querySelector(".modal")!.scrollTop;
  swapping = true;
  // By now the real one is gone, and any sheet taking its place is up.
  queueMicrotask(() => {
    const swapped = !swapping;
    swapping = false;
    // A page sliding out takes its sheet along with it (see Pages.tsx).
    const pageMoving = document.documentElement.dataset.move !== undefined;
    if (backdrop.isConnected || pageMoving || !motionOk()) return;
    ghost.classList.add("leaving");
    ghost.classList.toggle("swapped", swapped);
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    document.body.append(ghost);
    ghost.querySelector(".modal")!.scrollTop = scrolled;
    setTimeout(() => ghost.remove(), 260);
  });
}

/** Bottom-sheet modal. Closes with its ✕ button, a drag down, a backdrop click,
 *  or Escape. */
export function Modal({ title, onClose, children }: ModalProps) {
  const backdrop = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const node = backdrop.current!;
    if (swapping) node.classList.add("swapped");
    swapping = false;
    feel("open");
    return () => slideAway(node);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Drag it down to put it away. Touch events rather than React's, which can't
  // stop the page from scrolling along.
  useEffect(() => {
    const el = sheet.current!;
    let from: { x: number; y: number; at: number } | undefined;
    let dragging = false;
    const move = (y: number) => {
      el.style.transform = y ? `translateY(${y}px)` : "";
      backdrop.current!.style.setProperty("--dim", String(Math.max(0.15, 1 - y / el.offsetHeight)));
    };
    const start = (e: TouchEvent) => {
      const target = e.target as Element;
      const canDrag = el.scrollTop <= 0 && !target.closest("textarea, .message-preview");
      from =
        canDrag && e.touches.length === 1
          ? { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp }
          : undefined;
      dragging = false;
    };
    const drag = (e: TouchEvent) => {
      if (!from) return;
      const dy = e.touches[0].clientY - from.y;
      if (!dragging) {
        const dx = Math.abs(e.touches[0].clientX - from.x);
        if (Math.abs(dy) < 6 && dx < 6) return;
        if (dy < dx) {
          from = undefined;
          return;
        }
        dragging = true;
        el.style.transition = "none";
        el.style.animation = "none";
      }
      if (e.cancelable) e.preventDefault();
      // One that has to be answered gives a little, then holds.
      move(close.current ? Math.max(0, dy) : Math.max(0, Math.min(24, dy * 0.2)));
    };
    const end = (e: TouchEvent) => {
      if (!from || !dragging) return;
      const dy = e.changedTouches[0].clientY - from.y;
      const speed = dy / Math.max(1, e.timeStamp - from.at);
      from = undefined;
      dragging = false;
      if (e.type === "touchend" && close.current && (dy > 130 || (dy > 30 && speed > 0.6))) {
        feel("close");
        close.current();
        return;
      }
      el.style.transition = `transform 320ms ${SPRING}`;
      move(0);
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", drag, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", drag);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, []);

  return createPortal(
    <div
      className="modal-backdrop"
      ref={backdrop}
      onClick={
        onClose &&
        (() => {
          feel("close");
          onClose();
        })
      }
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={sheet}
        onClick={(e) => e.stopPropagation()}
      >
        {onClose && <span className="modal-grip" aria-hidden="true" />}
        <div className="modal-head">
          <h2>{title}</h2>
          {onClose && (
            <button
              type="button"
              className="btn icon"
              aria-label="Close"
              data-feel="close"
              onClick={onClose}
            >
              <Icon name="close" />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
