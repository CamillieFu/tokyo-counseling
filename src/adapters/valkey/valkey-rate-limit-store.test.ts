import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { connectValkey, scriptRunner } from "@/adapters/valkey/client";
import {
  createValkeyRateLimitStore,
  failureReason,
  RATE_LIMIT_SCRIPT,
  SKIP_AFTER_FAILURE_MS,
} from "@/adapters/valkey/valkey-rate-limit-store";
import { retryAfterSeconds } from "@/core/limits/rate-limits";
import type { Metrics } from "@/ports/metrics";

// The adapter's TypeScript side: keys, arguments, reading the script's reply and Retry-After. The Lua
// itself runs against a real Valkey in valkey-rate-limit-store.int.test.ts.

const metricsSpy = () => ({ count: vi.fn<Metrics["count"]>() });
const NOW = 1_800_000_030; // 30 s into a minute bucket
const MINUTE = { seconds: 60, max: 3 };
const TEN = { seconds: 600, max: 10 };

function storeReplying(reply: unknown) {
  const run = vi.fn(async (_keys: readonly string[], _args: readonly number[]) => reply);
  const metrics = metricsSpy();
  return { run, metrics, store: createValkeyRateLimitStore({ script: { run }, metrics }) };
}

describe("Valkey rate-limit store", () => {
  it("sends each window's current and previous counter, and now with each window's limits", async () => {
    const { store, run } = storeReplying([1, 0, 0, 0, 0, 0, 0]);
    await store.consume(
      [
        { key: "cid:c1", windows: [MINUTE] },
        { key: "net:n1", windows: [MINUTE, TEN] },
      ],
      NOW,
    );
    const minute = Math.floor(NOW / 60);
    const ten = Math.floor(NOW / 600);
    expect(run).toHaveBeenCalledWith(
      [
        `rl:cid:c1:60:${minute}`,
        `rl:cid:c1:60:${minute - 1}`,
        `rl:net:n1:60:${minute}`,
        `rl:net:n1:60:${minute - 1}`,
        `rl:net:n1:600:${ten}`,
        `rl:net:n1:600:${ten - 1}`,
      ],
      [NOW, 60, 3, 60, 3, 600, 10],
    );
  });

  it("allows when the script counted the request", async () => {
    await expect(
      storeReplying([1, 2, 0]).store.consume([{ key: "k", windows: [MINUTE] }], NOW),
    ).resolves.toEqual({
      allowed: true,
    });
  });

  it("waits as long as the fullest window needs, worked out as the memory store does", async () => {
    // Minute: 3 now and 0 before → full. Ten minutes: 9 now, 4 before → also full.
    const { store } = storeReplying([0, 3, 0, 9, 4]);
    const decision = await store.consume([{ key: "k", windows: [MINUTE, TEN] }], NOW);
    const expected = Math.max(retryAfterSeconds(3, 0, 30, MINUTE), retryAfterSeconds(9, 4, NOW % 600, TEN));
    expect(decision).toEqual({ allowed: false, retryAfterSeconds: expected });
  });

  it("asks nothing of Valkey when there is nothing to check", async () => {
    const { store, run } = storeReplying(null);
    await expect(store.consume([], NOW)).resolves.toEqual({ allowed: true });
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ["not a list", "OK"],
    ["the wrong length", [1, 0]],
    ["a negative count", [1, -1, 0]],
    ["a fraction", [1, 0.5, 0]],
  ])("counts and rethrows a reply that is %s, so the use case falls back to memory", async (_name, reply) => {
    const { store, metrics } = storeReplying(reply);
    await expect(store.consume([{ key: "k", windows: [MINUTE] }], NOW)).rejects.toThrow("Unexpected reply");
    expect(metrics.count).toHaveBeenCalledWith("rate_limit_store_failure", { reason: "reply" });
  });

  it("counts and rethrows a failed call", async () => {
    const metrics = metricsSpy();
    const store = createValkeyRateLimitStore({
      script: { run: async () => Promise.reject(new Error("Connection is closed.")) },
      metrics,
    });
    await expect(store.consume([{ key: "k", windows: [MINUTE] }], NOW)).rejects.toThrow("closed");
    expect(metrics.count).toHaveBeenCalledWith("rate_limit_store_failure", { reason: "unavailable" });
  });

  it("skips Valkey for a few seconds after a failure, so an outage costs one timeout, not one per message", async () => {
    let time = 0;
    const run = vi.fn<() => Promise<unknown>>(async () => Promise.reject(new Error("Command timed out")));
    const metrics = metricsSpy();
    const store = createValkeyRateLimitStore({ script: { run }, metrics, clock: () => time });
    const check = [{ key: "k", windows: [MINUTE] }];
    await expect(store.consume(check, NOW)).rejects.toThrow("timed out");
    time = SKIP_AFTER_FAILURE_MS - 1;
    await expect(store.consume(check, NOW)).rejects.toThrow("Skipping Valkey");
    expect(run).toHaveBeenCalledTimes(1);
    expect(metrics.count).toHaveBeenCalledTimes(1);
    time = SKIP_AFTER_FAILURE_MS;
    run.mockResolvedValueOnce([1, 0, 0]);
    await expect(store.consume(check, NOW)).resolves.toEqual({ allowed: true });
  });

  it.each([
    ["timeout", new Error("Command timed out")],
    ["server", Object.assign(new Error("WRONGPASS invalid username-password pair"), { name: "ReplyError" })],
    ["unavailable", new Error("Stream isn't writeable and enableOfflineQueue options is false")],
    ["unavailable", "not an error"],
  ])("tells operators the reason: %s", (reason, error) => {
    expect(failureReason(error)).toBe(reason);
  });
});

describe("scriptRunner", () => {
  const sha = createHash("sha1").update(RATE_LIMIT_SCRIPT).digest("hex");
  const client = (evalsha: () => Promise<unknown>) => ({
    evalsha: vi.fn(evalsha),
    eval: vi.fn(async () => "loaded"),
  });

  it("runs the script by its hash", async () => {
    const valkey = client(async () => "ran");
    await expect(scriptRunner(valkey as never, RATE_LIMIT_SCRIPT).run(["a", "b"], [1])).resolves.toBe("ran");
    expect(valkey.evalsha).toHaveBeenCalledWith(sha, 2, "a", "b", 1);
    expect(valkey.eval).not.toHaveBeenCalled();
  });

  it("sends the whole script once when the server doesn't have it", async () => {
    const valkey = client(async () => Promise.reject(new Error("NOSCRIPT No matching script.")));
    await expect(scriptRunner(valkey as never, RATE_LIMIT_SCRIPT).run(["a"], [1])).resolves.toBe("loaded");
    expect(valkey.eval).toHaveBeenCalledWith(RATE_LIMIT_SCRIPT, 1, "a", 1);
  });

  it.each([new Error("Connection is closed."), "not an error"])(
    "passes other failures on: %s",
    async (failure) => {
      const valkey = client(async () => Promise.reject(failure));
      await expect(scriptRunner(valkey as never, RATE_LIMIT_SCRIPT).run(["a"], [1])).rejects.toBe(failure);
      expect(valkey.eval).not.toHaveBeenCalled();
    },
  );
});

describe("connectValkey", () => {
  it("fails a check within a moment when Valkey can't be reached, instead of queueing it", async () => {
    // Port 1 on localhost refuses connections; nothing is ever listening there.
    const { rateLimitScript, close } = connectValkey("redis://127.0.0.1:1");
    const started = Date.now();
    await expect(rateLimitScript.run(["a"], [1])).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(1_000);
    // It keeps trying in the background without an unhandled error, and closes cleanly while down.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await expect(close()).resolves.toBeUndefined();
  });
});
