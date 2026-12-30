// Sideways dragging, for rows that swipe. Touch only: a mouse has the buttons
// that are always there too.

export interface Pan {
  /** Whether a drag may start. */
  allow?: () => boolean;
  /** How far the finger has gone, in pixels. */
  onMove: (dx: number) => void;
  /** Lifted, with how far it went and how fast in pixels per millisecond. */
  onEnd: (dx: number, speed: number) => void;
}

/** Follow sideways drags on an element, leaving up-and-down ones to scrolling. */
export function trackPan(el: HTMLElement, pan: Pan): () => void {
  let from: { x: number; y: number; at: number } | undefined;
  let panning = false;

  const start = (e: TouchEvent) => {
    panning = false;
    from =
      e.touches.length === 1 && (pan.allow?.() ?? true)
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp }
        : undefined;
  };
  const move = (e: TouchEvent) => {
    if (!from) return;
    const dx = e.touches[0].clientX - from.x;
    if (!panning) {
      const dy = Math.abs(e.touches[0].clientY - from.y);
      if (Math.abs(dx) < 8 && dy < 8) return;
      if (Math.abs(dx) < dy) {
        from = undefined;
        return;
      }
      panning = true;
    }
    if (e.cancelable) e.preventDefault();
    pan.onMove(dx);
  };
  const end = (e: TouchEvent) => {
    if (!from || !panning) return;
    const dx = e.type === "touchend" ? e.changedTouches[0].clientX - from.x : 0;
    const speed = dx / Math.max(1, e.timeStamp - from.at);
    from = undefined;
    pan.onEnd(dx, speed);
  };

  el.addEventListener("touchstart", start, { passive: true });
  el.addEventListener("touchmove", move, { passive: false });
  el.addEventListener("touchend", end);
  el.addEventListener("touchcancel", end);
  return () => {
    el.removeEventListener("touchstart", start);
    el.removeEventListener("touchmove", move);
    el.removeEventListener("touchend", end);
    el.removeEventListener("touchcancel", end);
  };
}
