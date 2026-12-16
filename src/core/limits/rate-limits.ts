// Rate limits (03 §11, 06 §8): they stop inhuman request rates only. Someone who talks a lot never
// notices; spending is bounded separately by the daily budget.

export interface Window {
  /** Length of the window in seconds. */
  seconds: number;
  /** Requests allowed in any sliding window of that length. */
  max: number;
}

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

/** Per conversation (`cid`): one message every 3 seconds for a minute, one every 5 sustained. Crisis-exempt. */
export const CONVERSATION_LIMITS: readonly Window[] = [
  { seconds: MINUTE, max: 20 },
  { seconds: 10 * MINUTE, max: 120 },
  { seconds: DAY, max: 1_500 },
];

/** Per network (IPv4, or IPv6 /64): high, because schools and carriers share addresses. Never exempt. */
export const NETWORK_LIMITS: readonly Window[] = [
  { seconds: 10 * MINUTE, max: 600 },
  { seconds: DAY, max: 10_000 },
];

/**
 * The sliding-window estimate from two fixed-window counters: the current window's count plus the
 * previous window's, weighted by how much of the previous window the sliding window still covers.
 * Stores only counts, never timestamps (03 §12).
 */
export function slidingCount(
  current: number,
  previous: number,
  elapsedInCurrent: number,
  seconds: number,
): number {
  const stillCovered = Math.max(0, 1 - elapsedInCurrent / seconds);
  return current + previous * stillCovered;
}

/**
 * Seconds until a request would be allowed in this window, rounded up and at least 1 (for `Retry-After`).
 * While the current window has room, that's when enough of the previous window's weight has slid out
 * (always before the rollover); when the current window alone is full, it's the rollover.
 */
export function retryAfterSeconds(
  current: number,
  previous: number,
  elapsedInCurrent: number,
  window: Window,
): number {
  if (current < window.max && previous > 0) {
    // Solve current + previous × (1 − t / seconds) < max for t.
    const slidOut = window.seconds * (1 - (window.max - current) / previous);
    return Math.max(1, Math.ceil(slidOut - elapsedInCurrent));
  }
  return Math.max(1, Math.ceil(window.seconds - elapsedInCurrent));
}
