import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Valkey } from "iovalkey";
import { scriptRunner } from "@/adapters/valkey/client";
import { createMemoryRateLimitStore } from "@/adapters/memory/memory-rate-limit-store";
import { createValkeyRateLimitStore, RATE_LIMIT_SCRIPT } from "@/adapters/valkey/valkey-rate-limit-store";
import type { RateCheck, RateLimitStore } from "@/ports/rate-limit-store";

// The Lua script against a real Valkey (the compose container locally, a service container in CI):
// it must decide exactly as the memory store does, count atomically, and expire its counters.

const url = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";
const NO_METRICS = { count: () => undefined };

let client: Valkey;
let store: RateLimitStore;

beforeAll(async () => {
  client = new Valkey(url, { maxRetriesPerRequest: 1, connectTimeout: 2_000 });
  await client.ping();
  store = createValkeyRateLimitStore({
    script: scriptRunner(client, RATE_LIMIT_SCRIPT),
    metrics: NO_METRICS,
  });
});
beforeEach(async () => {
  await client.flushdb();
});
afterAll(async () => {
  await client.quit();
});

/** A small deterministic random sequence, so a failure can be replayed. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return state / 2 ** 31;
  };
}

describe("Valkey rate-limit store against a real server", () => {
  it.each([1, 2, 3])(
    "decides exactly as the memory store across a random day of requests (seed %i)",
    async (seed) => {
      const next = random(seed);
      const memory = createMemoryRateLimitStore();
      const checks = (who: number): RateCheck[] => [
        {
          key: `cid:c${who}`,
          windows: [
            { seconds: 60, max: 5 },
            { seconds: 600, max: 20 },
          ],
        },
        { key: "net:shared", windows: [{ seconds: 600, max: 40 }] },
      ];
      let now = 1_800_000_000;
      let refused = 0;
      for (let step = 0; step < 400; step += 1) {
        now += Math.floor(next() * 20);
        const who = Math.floor(next() * 3);
        const fromValkey = await store.consume(checks(who), now);
        const fromMemory = await memory.consume(checks(who), now);
        expect(fromValkey, `step ${step} at ${now}`).toEqual(fromMemory);
        if (!fromValkey.allowed) refused += 1;
      }
      // The day must reach the limits, or this compares only the easy case.
      expect(refused).toBeGreaterThan(20);
    },
  );

  it("counts a request only when every window of every key allows it", async () => {
    const tight = [{ key: "cid:a", windows: [{ seconds: 60, max: 1 }] }];
    const both: RateCheck[] = [...tight, { key: "net:n", windows: [{ seconds: 60, max: 10 }] }];
    await store.consume(tight, 1_800_000_000);
    expect(await store.consume(both, 1_800_000_001)).toMatchObject({ allowed: false });
    // The refused request wasn't counted on the network either.
    const bucket = Math.floor(1_800_000_001 / 60);
    expect(await client.get(`rl:net:n:60:${bucket}`)).toBeNull();
  });

  it("is atomic: many requests at once never let more through than the limit", async () => {
    const checks = [{ key: "cid:burst", windows: [{ seconds: 60, max: 7 }] }];
    const decisions = await Promise.all(
      Array.from({ length: 50 }, () => store.consume(checks, 1_800_000_010)),
    );
    expect(decisions.filter((decision) => decision.allowed)).toHaveLength(7);
  });

  it("expires each counter after two of its windows", async () => {
    await store.consume([{ key: "cid:e", windows: [{ seconds: 60, max: 5 }] }], 1_800_000_000);
    const ttl = await client.ttl(`rl:cid:e:60:${Math.floor(1_800_000_000 / 60)}`);
    expect(ttl).toBeGreaterThan(100);
    expect(ttl).toBeLessThanOrEqual(120);
  });
});
