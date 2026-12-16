import type { Message, RawMessageStreamEvent } from "@anthropic-ai/sdk/resources/messages/messages";
import { describe, expect, it, vi } from "vitest";
import type { AnthropicCalls } from "@/adapters/anthropic/client";
import {
  createGatedAnthropic,
  GateClosedError,
  usageOf,
  type GatedOptions,
} from "@/adapters/anthropic/gated";
import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";

const NOW = new Date("2026-12-17T12:00:00Z");
const params = { model: "claude-sonnet-5-5", max_tokens: 10, messages: [] };
const opts = (priority: "new" | "ongoing" | "crisis" = "new", conversationId = "c1"): GatedOptions => ({
  maxRetries: 0,
  budget: { priority, conversationId },
});

const start = (input: number, cacheRead = 0) =>
  ({
    type: "message_start",
    message: {
      usage: {
        input_tokens: input,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: cacheRead,
        output_tokens: 1,
      },
    },
  }) as unknown as RawMessageStreamEvent;
const delta = (output: number) =>
  ({
    type: "message_delta",
    delta: { stop_reason: "end_turn" },
    usage: { output_tokens: output },
  }) as unknown as RawMessageStreamEvent;

function fakeCalls(events: RawMessageStreamEvent[] = [start(1_000_000), delta(100_000)]): AnthropicCalls {
  return {
    stream: vi.fn(async () =>
      (async function* () {
        yield* events;
      })(),
    ),
    create: vi.fn(
      async () => ({ usage: { input_tokens: 1_000_000, output_tokens: 0 } }) as unknown as Message,
    ),
  };
}

const limits = { dailyBudgetUsd: 10, attemptsPerMinute: 10, maxConcurrent: 2 };

async function drain(iterable: AsyncIterable<unknown>) {
  for await (const _ of iterable) {
    // consume
  }
}

describe("GatedAnthropic", () => {
  it("charges a streamed reply's real cost from the usage events", async () => {
    const ledger = createMemorySpendLedger();
    const gate = createGatedAnthropic(fakeCalls(), limits, ledger, () => NOW);
    await drain(await gate.stream(params, opts()));
    // 1M input × $2 + 100k output × $10 = $3.
    expect(ledger.spentToday(NOW)).toBeCloseTo(3);
    expect(gate.shareUsedToday()).toBeCloseTo(0.3);
  });

  it("charges a single response's cost, and passes the request options through without the budget", async () => {
    const ledger = createMemorySpendLedger();
    const calls = fakeCalls();
    const gate = createGatedAnthropic(calls, limits, ledger, () => NOW);
    await gate.create(params, { ...opts(), timeout: 2000 });
    expect(ledger.spentToday(NOW)).toBeCloseTo(2);
    expect(vi.mocked(calls.create).mock.calls[0]?.[1]).toEqual({ maxRetries: 0, timeout: 2000 });
  });

  it("charges an abandoned stream for what it used so far", async () => {
    const ledger = createMemorySpendLedger();
    const gate = createGatedAnthropic(
      fakeCalls([start(1_000_000), delta(0), delta(0)]),
      limits,
      ledger,
      () => NOW,
    );
    const stream = (await gate.stream(params, opts()))[Symbol.asyncIterator]();
    await stream.next();
    await stream.return?.(undefined);
    expect(ledger.spentToday(NOW)).toBeCloseTo(2);
  });

  it("refuses once the shared budget is used, but lets a crisis conversation use the reserve", async () => {
    const ledger = createMemorySpendLedger();
    ledger.record(9.5, NOW);
    const gate = createGatedAnthropic(fakeCalls(), limits, ledger, () => NOW);
    await expect(gate.stream(params, opts("ongoing"))).rejects.toEqual(new GateClosedError("budget"));
    await expect(gate.stream(params, opts("crisis"))).resolves.toBeDefined();
  });

  it("charges a crisis conversation's reserve use to that conversation, and caps it", async () => {
    const ledger = createMemorySpendLedger();
    ledger.record(9, NOW);
    const gate = createGatedAnthropic(fakeCalls([start(1000), delta(100)]), limits, ledger, () => NOW);
    await drain(await gate.stream(params, opts("crisis", "c9")));
    expect(ledger.reserveSpentBy("c9", NOW)).toBeGreaterThan(0);
    ledger.record(1, NOW, { conversationId: "c9" }); // past its 2% share of the reserve
    await expect(gate.stream(params, opts("crisis", "c9"))).rejects.toEqual(new GateClosedError("budget"));
  });

  it("limits attempts per minute, counting the SDK's retries, with a share kept for crisis", async () => {
    const gate = createGatedAnthropic(
      fakeCalls(),
      { ...limits, dailyBudgetUsd: 1_000 },
      createMemorySpendLedger(),
      () => NOW,
    );
    for (let i = 0; i < 4; i += 1) await drain(await gate.stream(params, { ...opts(), maxRetries: 1 }));
    // 8 attempts used; 9 is the non-crisis share of 10.
    await expect(gate.stream(params, { ...opts(), maxRetries: 1 })).rejects.toEqual(
      new GateClosedError("rate"),
    );
    await expect(gate.stream(params, { ...opts("crisis"), maxRetries: 1 })).resolves.toBeDefined();
  });

  it("lets attempts older than a minute fall out of the count", async () => {
    let now = NOW;
    const gate = createGatedAnthropic(
      fakeCalls(),
      { ...limits, dailyBudgetUsd: 1_000, attemptsPerMinute: 1 },
      createMemorySpendLedger(),
      () => now,
    );
    await drain(await gate.stream(params, opts("crisis")));
    now = new Date(NOW.getTime() + 61_000);
    await expect(gate.stream(params, opts("crisis"))).resolves.toBeDefined();
  });

  it("limits calls at once, and frees the slot when a call ends or fails", async () => {
    const calls = fakeCalls();
    const gate = createGatedAnthropic(
      calls,
      { ...limits, dailyBudgetUsd: 1_000, maxConcurrent: 1 },
      createMemorySpendLedger(),
      () => NOW,
    );
    const open = await gate.stream(params, opts("crisis"));
    await expect(gate.stream(params, opts("crisis"))).rejects.toEqual(new GateClosedError("concurrency"));
    await drain(open);
    vi.mocked(calls.stream).mockRejectedValueOnce(new Error("network"));
    await expect(gate.stream(params, opts("crisis"))).rejects.toThrow("network");
    vi.mocked(calls.create).mockRejectedValueOnce(new Error("network"));
    await expect(gate.create(params, opts("crisis"))).rejects.toThrow("network");
    await expect(gate.stream(params, opts("crisis"))).resolves.toBeDefined();
  });

  it("reads usage that a stream never reported as zero", () => {
    expect(usageOf(undefined, 5)).toEqual({ input: 0, cacheWrite: 0, cacheRead: 0, output: 5 });
  });
});
