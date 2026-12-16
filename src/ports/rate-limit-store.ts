import type { Window } from "@/core/limits/rate-limits";

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * Shared rate-limit counters (06 §8): Valkey in production, memory locally. `consume` checks every
 * window first and only counts the request if all allow it, so rejected requests don't count.
 */
export interface RateLimitStore {
  /** `key` is already scoped and hashed (e.g. `cid:…`, `net:<hmac>`); `now` is in seconds. */
  consume(key: string, windows: readonly Window[], now: number): Promise<RateDecision>;
}
