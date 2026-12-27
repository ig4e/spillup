/** What this browser's glass took before: the last time, and whether it was compiled before then. */
export interface Took { ms: number; known: boolean }

/** The first time ever gets a little, once: a slow driver takes minutes. */
export const FIRST_WAIT = 2500;
export const SLOW_WAIT = 300;
const LEAST = 700, SPARE = 1.6;

/**
 * How long the dashboard waits for its glass before it opens without. What was compiled before comes from the
 * browser's own store, which takes a phone a second or two and a computer an instant, so the last time tells.
 */
export function patience(last: Took | undefined, slow: boolean): number {
  if (!last) return slow ? SLOW_WAIT : FIRST_WAIT;
  if (!last.known) return FIRST_WAIT;
  return last.ms > FIRST_WAIT ? SLOW_WAIT : Math.min(FIRST_WAIT, Math.max(LEAST, last.ms * SPARE));
}
