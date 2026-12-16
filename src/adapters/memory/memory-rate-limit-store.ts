import { retryAfterSeconds, slidingCount } from "@/core/limits/rate-limits";
import type { RateCheck, RateDecision, RateLimitStore } from "@/ports/rate-limit-store";

// Rate-limit counters in this process's memory: the local adapter, and the fallback when Valkey is
// unreachable (03 §11, with halved limits there). Same sliding-window-counter algorithm as the Valkey
// script (06 §8), so local behaviour matches production. Only counts are kept, never timestamps.

interface Counter {
  bucket: number;
  count: number;
}

/** Keeps at most `maxKeys` counters; the oldest are dropped first, so memory stays bounded under a flood. */
export function createMemoryRateLimitStore({ maxKeys = 100_000 }: { maxKeys?: number } = {}): RateLimitStore {
  const counters = new Map<string, Counter>();

  const read = (key: string, bucket: number): number => {
    const counter = counters.get(key);
    return counter?.bucket === bucket ? counter.count : 0;
  };

  const increment = (key: string, bucket: number) => {
    const count = read(key, bucket) + 1;
    counters.delete(key); // re-insert so Map order tracks recency
    counters.set(key, { bucket, count });
    if (counters.size > maxKeys) {
      const oldest = counters.keys().next().value;
      if (oldest !== undefined) counters.delete(oldest);
    }
  };

  return {
    async consume(checks: readonly RateCheck[], now: number): Promise<RateDecision> {
      let wait = 0;
      for (const { key, windows } of checks) {
        for (const window of windows) {
          const bucket = Math.floor(now / window.seconds);
          const base = `${key}:${window.seconds}`;
          const current = read(`${base}:${bucket}`, bucket);
          const previous = read(`${base}:${bucket - 1}`, bucket - 1);
          const elapsed = now - bucket * window.seconds;
          // The tolerance keeps float error (3 × ⅔ = 2.0000000000000004) from denying an on-time retry.
          if (slidingCount(current, previous, elapsed, window.seconds) + 1 > window.max + 1e-9) {
            wait = Math.max(wait, retryAfterSeconds(current, previous, elapsed, window));
          }
        }
      }
      if (wait > 0) return { allowed: false, retryAfterSeconds: wait };
      for (const { key, windows } of checks) {
        for (const window of windows) {
          const bucket = Math.floor(now / window.seconds);
          increment(`${key}:${window.seconds}:${bucket}`, bucket);
        }
      }
      return { allowed: true };
    },
  };
}
