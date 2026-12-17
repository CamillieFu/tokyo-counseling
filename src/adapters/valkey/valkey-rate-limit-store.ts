import { retryAfterSeconds, slidingCount, type Window } from "@/core/limits/rate-limits";
import type { Metrics } from "@/ports/metrics";
import type { RateCheck, RateDecision, RateLimitStore } from "@/ports/rate-limit-store";

// Rate-limit counters in Valkey, shared by every task (06 §8): the same sliding-window counter as the
// memory store, in one Lua script so checking every window of every key and counting the request is
// atomic. Only counts are stored, never timestamps; each counter expires after two of its windows.

/**
 * KEYS: each window's current and previous counter, in pairs; ARGV: now, then each window's seconds
 * and max. Counts only if every window allows; returns `{allowed, current₁, previous₁, …}` for
 * `Retry-After`. Same formula and 1e-9 tolerance as `slidingCount` and the memory store.
 */
export const RATE_LIMIT_SCRIPT = `
local now = tonumber(ARGV[1])
local windows = (#ARGV - 1) / 2
local allowed = 1
local counts = {}
for i = 0, windows - 1 do
  local seconds = tonumber(ARGV[2 + i * 2])
  local max = tonumber(ARGV[3 + i * 2])
  local current = tonumber(redis.call('GET', KEYS[1 + i * 2]) or '0')
  local previous = tonumber(redis.call('GET', KEYS[2 + i * 2]) or '0')
  local elapsed = now - math.floor(now / seconds) * seconds
  local covered = math.max(0, 1 - elapsed / seconds)
  if current + previous * covered + 1 > max + 1e-9 then allowed = 0 end
  counts[#counts + 1] = current
  counts[#counts + 1] = previous
end
if allowed == 1 then
  for i = 0, windows - 1 do
    local seconds = tonumber(ARGV[2 + i * 2])
    redis.call('INCR', KEYS[1 + i * 2])
    redis.call('EXPIRE', KEYS[1 + i * 2], seconds * 2 + 60)
  end
end
table.insert(counts, 1, allowed)
return counts
`;

/** What the store needs from a Valkey client: run the script with these keys and arguments. */
export interface RateLimitScript {
  run(keys: readonly string[], args: readonly number[]): Promise<unknown>;
}

const counterKey = (key: string, window: Window, bucket: number) => `rl:${key}:${window.seconds}:${bucket}`;

/**
 * After a failure, checks skip Valkey for this long and use the in-memory fallback straight away, so
 * an outage costs one timeout every few seconds, not one on every message.
 */
export const SKIP_AFTER_FAILURE_MS = 5_000;

class UnexpectedReplyError extends Error {}

/** Why a check failed, as a tag operators can act on; never the error's text, which could hold details. */
export function failureReason(error: unknown): "timeout" | "unavailable" | "reply" | "server" {
  if (error instanceof UnexpectedReplyError) return "reply";
  const message = error instanceof Error ? error.message : "";
  if (/timed out/i.test(message)) return "timeout";
  if (error instanceof Error && error.name === "ReplyError") return "server";
  return "unavailable";
}

function parseReply(reply: unknown, windows: number): { allowed: boolean; counts: number[] } {
  if (
    !Array.isArray(reply) ||
    reply.length !== 1 + windows * 2 ||
    !reply.every((value) => typeof value === "number" && Number.isInteger(value) && value >= 0)
  ) {
    throw new UnexpectedReplyError("Unexpected reply from the rate-limit script");
  }
  const [allowed, ...counts] = reply as number[];
  return { allowed: allowed === 1, counts };
}

export function createValkeyRateLimitStore({
  script,
  metrics,
  clock = () => Date.now(),
}: {
  script: RateLimitScript;
  metrics: Metrics;
  /** Milliseconds, for skipping Valkey after a failure. */
  clock?: () => number;
}): RateLimitStore {
  let skipUntil = 0;
  return {
    async consume(checks: readonly RateCheck[], now: number): Promise<RateDecision> {
      const windows = checks.flatMap(({ key, windows }) => windows.map((window) => ({ key, window })));
      if (windows.length === 0) return { allowed: true };
      const keys: string[] = [];
      const args: number[] = [now];
      for (const { key, window } of windows) {
        const bucket = Math.floor(now / window.seconds);
        keys.push(counterKey(key, window, bucket), counterKey(key, window, bucket - 1));
        args.push(window.seconds, window.max);
      }

      if (clock() < skipUntil) throw new Error("Skipping Valkey after a recent failure");
      let reply: { allowed: boolean; counts: number[] };
      try {
        reply = parseReply(await script.run(keys, args), windows.length);
      } catch (error) {
        // The use case falls back to halved in-memory limits (03 §11); counted by reason, so an outage
        // (or a wrong password, or a certificate) is noticed and told apart.
        metrics.count("rate_limit_store_failure", { reason: failureReason(error) });
        skipUntil = clock() + SKIP_AFTER_FAILURE_MS;
        throw error;
      }
      if (reply.allowed) return { allowed: true };

      let wait = 1;
      windows.forEach(({ window }, index) => {
        const current = reply.counts[index * 2] ?? 0;
        const previous = reply.counts[index * 2 + 1] ?? 0;
        const elapsed = now - Math.floor(now / window.seconds) * window.seconds;
        if (slidingCount(current, previous, elapsed, window.seconds) + 1 > window.max + 1e-9) {
          wait = Math.max(wait, retryAfterSeconds(current, previous, elapsed, window));
        }
      });
      return { allowed: false, retryAfterSeconds: wait };
    },
  };
}
