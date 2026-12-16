import type { Window } from "@/core/limits/rate-limits";

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** One scope to check: an already scoped and hashed key (e.g. `cid:…`, `net:<hmac>`) and its windows. */
export interface RateCheck {
  key: string;
  windows: readonly Window[];
}

/**
 * Shared rate-limit counters (06 §8): Valkey in production, memory locally. `consume` checks every
 * window of every key first and only counts the request if all allow it, atomically, so a request
 * rejected by one scope is counted in none (the Valkey adapter does this in one Lua script).
 */
export interface RateLimitStore {
  /** `now` is in seconds. */
  consume(checks: readonly RateCheck[], now: number): Promise<RateDecision>;
}
