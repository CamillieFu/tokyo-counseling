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

  it("waits for the previous window's weight to slide out when that comes first", () => {
    // 5 now + 10 × (1 − 15/60) = 12.5 ≥ 10; below 10 once 10 × (1 − t/60) < 5, at t = 30.
    expect(retryAfterSeconds(5, 10, 15, window)).toBe(15);
  });

  it("waits until the window rolls over when the current window alone is full", () => {
    expect(retryAfterSeconds(10, 0, 20, window)).toBe(40);
  });

  it("rounds a fractional wait up: 9 now and 40 before frees a place at 58.5 s, 8.5 s after 50 s", () => {
    expect(retryAfterSeconds(9, 40, 50, window)).toBe(9);
  });

  it("waits for the rollover when the current window is full, whatever came before", () => {
    expect(retryAfterSeconds(10, 30, 20, window)).toBe(40);
  });

  it("is always at least one second", () => {
    expect(retryAfterSeconds(10, 0, 59.9, window)).toBe(1);
  });
});
