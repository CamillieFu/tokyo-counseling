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

/** When the day's AI budget runs low, a throttled conversation may send at most this (06 §8). */
export const SLOWDOWN_LIMITS: readonly Window[] = [{ seconds: MINUTE, max: 4 }];

/** Wrap-ups per conversation (03 §11): each sends the whole conversation, so far fewer than messages. */
export const WRAP_UP_LIMITS: readonly Window[] = [{ seconds: 60 * MINUTE, max: 10 }];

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
 * Seconds until one more request fits this window (sliding count + 1 ≤ max), rounded up and at least 1,
 * for `Retry-After`. Retrying exactly then succeeds, unless other requests got in first.
 */
export function retryAfterSeconds(
  current: number,
  previous: number,
  elapsedInCurrent: number,
  window: Window,
): number {
  const room = window.max - 1; // the sliding count must fall to this for one more to fit
  if (current <= room) {
    if (previous === 0) return 1;
    // Solve current + previous × (1 − t / seconds) ≤ room for t; always within this window.
    const t = window.seconds * (1 - (room - current) / previous);
    return Math.max(1, Math.ceil(t - elapsedInCurrent));
  }
  // The current window alone is full. After the rollover it weighs current × (1 − t / seconds),
  // so one more fits once that falls to `room`.
  const afterRollover = window.seconds * (1 - room / current);
  return Math.max(1, Math.ceil(window.seconds - elapsedInCurrent + afterRollover));
}
