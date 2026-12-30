import autoAnimate from "@formkit/auto-animate";

const watched = new WeakSet<HTMLElement>();

/** Put `ref={smooth}` on anything whose children come and go: they fade in, and
 *  the rest slide over to make room. Does nothing under Reduce Motion. */
export function smooth(el: HTMLElement | null): void {
  if (!el || watched.has(el)) return;
  watched.add(el);
  autoAnimate(el, { duration: 240, easing: "cubic-bezier(0.3, 1.1, 0.5, 1)" });
}
