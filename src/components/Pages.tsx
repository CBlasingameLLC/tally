import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Routes, useLocation, useNavigationType, type Location } from "react-router-dom";
import { motionOk } from "../lib/feel";

/** Set by our Back button. Swiping back on an iPhone moves the page itself, and
 *  moving it a second time would look like a stutter. */
let backTapped = false;
export function noteBackTap(): void {
  backTapped = true;
}

type Move = "push" | "pop" | "swap" | undefined;

/** Where each page was scrolled to, for coming back to it. */
const scrolled = new Map<string, number>();

/** Bring a page back to where it was. What's on it loads a moment after the
 *  page does, so keep trying until it's tall enough. */
function scrollBack(y: number, tries = 20): void {
  window.scrollTo(0, y);
  if (window.scrollY < y - 1 && tries > 0) {
    requestAnimationFrame(() => scrollBack(y, tries - 1));
  }
}

/** The app's routes, sliding forward as you go deeper and back as you return. */
export function Pages({ children }: { children: ReactNode }) {
  const next = useLocation();
  const kind = useNavigationType();
  const [shown, setShown] = useState<{ location: Location; move: Move }>({
    location: next,
    move: undefined,
  });
  const showing = useRef(shown.location);

  useEffect(() => {
    history.scrollRestoration = "manual";
  }, []);

  useLayoutEffect(() => {
    const from = showing.current;
    if (next === from) return;
    showing.current = next;
    // The same page with a sheet opened over it (?send=1) isn't going anywhere.
    const samePage = next.pathname === from.pathname;
    let move: Move =
      samePage || !motionOk()
        ? undefined
        : kind === "PUSH"
          ? "push"
          : kind === "REPLACE"
            ? "swap"
            : backTapped
              ? "pop"
              : undefined;
    backTapped = false;
    if (!samePage) scrolled.set(from.key, window.scrollY);

    const go = (withMove: Move) => {
      // The latest, in case it changed again while a transition was starting.
      flushSync(() => setShown({ location: showing.current, move: withMove }));
      if (samePage) return;
      if (kind === "POP") scrollBack(scrolled.get(next.key) ?? 0);
      else window.scrollTo(0, 0);
    };

    // Outside React's own commit, where flushSync isn't allowed.
    queueMicrotask(() => {
      if (move && document.startViewTransition) {
        const root = document.documentElement;
        root.dataset.move = move;
        const transition = document.startViewTransition(() => {
          // A sheet that was closing belongs to the page that's leaving.
          document.querySelectorAll(".modal-backdrop.leaving").forEach((el) => el.remove());
          go(undefined);
        });
        transition.finished.finally(() => {
          if (root.dataset.move === move) delete root.dataset.move;
        });
        // Skipped, because another one started or the app went to the background.
        transition.ready.catch(() => {});
      } else {
        go(move);
      }
    });
  }, [next, kind]);

  return (
    <div className={shown.move ? `pages ${shown.move}` : "pages"} key={shown.location.pathname}>
      <Routes location={shown.location}>{children}</Routes>
    </div>
  );
}
