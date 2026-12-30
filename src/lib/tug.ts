/** Half the bar at zero; the most one side can take is four fifths, so there's
 *  always some of the other color left. */
const REACH = 0.3;
/** Around here ($60) a tab has pulled about two thirds of the way over. */
const SCALE_CENTS = 6000;

/** How much of a tug bar is mine, from 0 to 1. More when they owe me, less
 *  when I owe them. It eases off, so $20 is visible and $2,000 still fits. */
export function tugShare(netCents: number): number {
  const pull = 1 - Math.exp(-Math.abs(netCents) / SCALE_CENTS);
  return 0.5 + Math.sign(netCents) * REACH * pull;
}
