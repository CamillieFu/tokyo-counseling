import { describe, expect, it } from "vitest";
import {
  CONVERSATION_LIMITS,
  NETWORK_LIMITS,
  retryAfterSeconds,
  slidingCount,
} from "@/core/limits/rate-limits";

describe("the limits stop only inhuman rates (03 §11)", () => {
  it("lets one conversation keep up a message every 5 seconds for 10 minutes, faster than anyone types", () => {
    const tenMinutes = CONVERSATION_LIMITS.find((w) => w.seconds === 600)?.max ?? 0;
    expect(tenMinutes).toBeGreaterThanOrEqual(600 / 5);
  });

  it("gives a shared network far more room than one conversation", () => {
    const network10 = NETWORK_LIMITS.find((w) => w.seconds === 600)?.max ?? 0;
    const conversation10 = CONVERSATION_LIMITS.find((w) => w.seconds === 600)?.max ?? 0;
    expect(network10).toBeGreaterThanOrEqual(5 * conversation10);
  });
});

describe("slidingCount", () => {
  it("weights the previous window by how much of it the sliding window still covers", () => {
    expect(slidingCount(4, 10, 15, 60)).toBe(4 + 10 * 0.75);
    expect(slidingCount(4, 10, 60, 60)).toBe(4);
    expect(slidingCount(4, 10, 0, 60)).toBe(14);
  });
});

describe("retryAfterSeconds", () => {
  const window = { seconds: 60, max: 10 };

  it("waits for the previous window's weight to slide out so one more fits", () => {
    // 5 now + 10 × (1 − t/60) ≤ 9 at t = 36, which is 21 s after 15 s.
    expect(retryAfterSeconds(5, 10, 15, window)).toBe(21);
  });

  it("is one second when nothing came before and the window has room", () => {
    expect(retryAfterSeconds(5, 0, 15, window)).toBe(1);
  });

  it("when the current window alone is full, waits past the rollover until its weight slides out", () => {
    // Rollover in 40 s; then 10 × (1 − t/60) ≤ 9 at t = 6.
    expect(retryAfterSeconds(10, 0, 20, window)).toBe(46);
    expect(retryAfterSeconds(1, 0, 20, { seconds: 60, max: 1 })).toBe(100);
  });
});
