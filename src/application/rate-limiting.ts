import type { RateCheck, RateDecision, RateLimitStore } from "@/ports/rate-limit-store";

/** Half of every window's allowance: the stricter fallback while the shared store is down (03 §11). */
export function halved(checks: readonly RateCheck[]): RateCheck[] {
  return checks.map(({ key, windows }) => ({
    key,
    windows: windows.map((window) => ({ ...window, max: Math.max(1, Math.floor(window.max / 2)) })),
  }));
}

/**
 * Counts in the shared store; if it fails, in this process's memory at half the limits, so an outage
 * neither blocks someone who needs to talk nor removes every limit (03 §11).
 */
export async function consumeWithFallback(
  deps: { rateLimits: RateLimitStore; fallbackRateLimits: RateLimitStore },
  checks: RateCheck[],
  now: number,
): Promise<RateDecision> {
  if (checks.length === 0) return { allowed: true };
  try {
    return await deps.rateLimits.consume(checks, now);
  } catch {
    try {
      return await deps.fallbackRateLimits.consume(halved(checks), now);
    } catch {
      return { allowed: true };
    }
  }
}
