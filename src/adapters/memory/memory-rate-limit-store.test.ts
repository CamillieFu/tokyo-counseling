import { describe, expect, it } from "vitest";
import { createMemoryRateLimitStore } from "@/adapters/memory/memory-rate-limit-store";

const perMinute = [{ seconds: 60, max: 3 }];

describe("memory rate-limit store", () => {
  it("allows up to the limit, then rejects with a retry time", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i += 1)
      await expect(store.consume("k", perMinute, 600)).resolves.toEqual({ allowed: true });
    await expect(store.consume("k", perMinute, 600)).resolves.toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });

  it("doesn't count rejected requests, so retrying doesn't dig the hole deeper", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i += 1) await store.consume("k", perMinute, 600);
    for (let i = 0; i < 50; i += 1) await store.consume("k", perMinute, 610);
    // Next window: the previous window's 3 weigh 3 × (1 − 30/60) = 1.5, so 1 more is allowed, not 0.
    await expect(store.consume("k", perMinute, 690)).resolves.toEqual({ allowed: true });
  });

  it("checks every window before counting any", async () => {
    const store = createMemoryRateLimitStore();
    const windows = [
      { seconds: 60, max: 100 },
      { seconds: 3_600, max: 2 },
    ];
    await store.consume("k", windows, 0);
    await store.consume("k", windows, 1);
    await expect(store.consume("k", windows, 2)).resolves.toMatchObject({ allowed: false });
  });

  it("keeps keys apart", async () => {
    const store = createMemoryRateLimitStore();
    for (let i = 0; i < 3; i += 1) await store.consume("a", perMinute, 0);
    await expect(store.consume("b", perMinute, 0)).resolves.toEqual({ allowed: true });
  });

  it("forgets the least recently used keys past its size limit, so a flood can't exhaust memory", async () => {
    const store = createMemoryRateLimitStore({ maxKeys: 2 });
    for (let i = 0; i < 3; i += 1) await store.consume("a", perMinute, 0);
    await store.consume("b", perMinute, 0);
    await store.consume("c", perMinute, 0); // evicts a
    await expect(store.consume("a", perMinute, 0)).resolves.toEqual({ allowed: true });
  });
});
