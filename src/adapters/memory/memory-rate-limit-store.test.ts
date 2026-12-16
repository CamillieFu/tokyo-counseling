import { describe, expect, it } from "vitest";
import { createMemoryRateLimitStore } from "@/adapters/memory/memory-rate-limit-store";
import type { RateDecision } from "@/ports/rate-limit-store";

const perMinute = [{ seconds: 60, max: 3 }];
const one = (key: string) => [{ key, windows: perMinute }];

describe("memory rate-limit store", () => {
  it("allows up to the limit, then rejects with a retry time", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i += 1)
      await expect(store.consume(one("k"), 600)).resolves.toEqual({ allowed: true });
    await expect(store.consume(one("k"), 600)).resolves.toEqual({ allowed: false, retryAfterSeconds: 80 });
  });

  it("allows a retry made exactly when Retry-After says", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i += 1) await store.consume(one("k"), 600);
    const denied = (await store.consume(one("k"), 630)) as Extract<RateDecision, { allowed: false }>;
    await expect(store.consume(one("k"), 630 + denied.retryAfterSeconds - 1)).resolves.toMatchObject({
      allowed: false,
    });
    await expect(store.consume(one("k"), 630 + denied.retryAfterSeconds)).resolves.toEqual({ allowed: true });
  });

  it("doesn't count rejected requests, so retrying doesn't dig the hole deeper", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i += 1) await store.consume(one("k"), 600);
    for (let i = 0; i < 50; i += 1) await store.consume(one("k"), 610);
    // Next window at 40 s in: the previous window's 3 weigh 3 × (1 − 40/60) = 1, so one more fits.
    await expect(store.consume(one("k"), 700)).resolves.toEqual({ allowed: true });
  });

  it("counts a request in no scope when any scope rejects it", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i += 1) await store.consume(one("conversation"), 0);
    const both = [...one("network"), ...one("conversation")];
    for (let i = 0; i < 10; i += 1)
      await expect(store.consume(both, 1)).resolves.toMatchObject({ allowed: false });
    // The network scope was never charged for those rejections.
    for (let i = 0; i < 3; i += 1)
      await expect(store.consume(one("network"), 2)).resolves.toEqual({ allowed: true });
  });

  it("checks every window before counting any", async () => {
    const store = createMemoryRateLimitStore();
    const windows = [
      { seconds: 60, max: 100 },
      { seconds: 3_600, max: 2 },
    ];
    await store.consume([{ key: "k", windows }], 0);
    await store.consume([{ key: "k", windows }], 1);
    await expect(store.consume([{ key: "k", windows }], 2)).resolves.toMatchObject({ allowed: false });
  });

  it("keeps keys apart", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i += 1) await store.consume(one("a"), 0);
    await expect(store.consume(one("b"), 0)).resolves.toEqual({ allowed: true });
  });

  it("forgets the least recently used keys past its size limit, so a flood can't exhaust memory", async () => {
    const store = createMemoryRateLimitStore({ maxKeys: 2 });
    for (let i = 0; i < 3; i += 1) await store.consume(one("a"), 0);
    await store.consume(one("b"), 0);
    await store.consume(one("c"), 0); // evicts a
    await expect(store.consume(one("a"), 0)).resolves.toEqual({ allowed: true });
  });
});
