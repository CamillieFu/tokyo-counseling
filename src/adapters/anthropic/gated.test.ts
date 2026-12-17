import type { Message, RawMessageStreamEvent } from "@anthropic-ai/sdk/resources/messages/messages";
import { describe, expect, it, vi } from "vitest";
import type { AnthropicCalls } from "@/adapters/anthropic/client";
import {
  createGatedAnthropic,
  GateClosedError,
  requestSize,
  usageOf,
  type GatedCalls,
  type GatedOptions,
} from "@/adapters/anthropic/gated";
import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";
import { RESERVE_CAP_SHARE, sharedPoolUsd, worstCaseCostUsd } from "@/core/spend/budget";
import type { Priority, Purpose } from "@/core/spend/budget";

const NOW = new Date("2026-12-17T12:00:00Z");
const params = {
  model: "claude-sonnet-5-5",
  max_tokens: 1_000,
  messages: [{ role: "user" as const, content: "x".repeat(984) }],
};
/** What a call with `params` holds while it runs. */
const HOLD = worstCaseCostUsd({ characters: 984, messages: 2, maxTokens: 1_000 }, { input: 2, output: 10 });

const opts = (
  priority: Priority = "new",
  conversationId = "c1",
  networkKey: string | null = "n1",
  purpose: Purpose = "reply",
): GatedOptions => ({ maxRetries: 0, budget: { priority, conversationId, networkKey }, purpose });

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
const delta = (output: number, usage: Record<string, number | null> = {}) =>
  ({
    type: "message_delta",
    delta: { stop_reason: "end_turn" },
    usage: { output_tokens: output, ...usage },
  }) as unknown as RawMessageStreamEvent;

/** A reply of 1,000 input and 500 output tokens: $0.007 at Sonnet's price. */
const REPLY = [start(1_000), delta(500)];
const REPLY_USD = 0.007;

function fakeCalls(events: RawMessageStreamEvent[] = REPLY): AnthropicCalls {
  return {
    stream: vi.fn(async () =>
      (async function* () {
        yield* events;
      })(),
    ),
    create: vi.fn(async () => ({ usage: { input_tokens: 1_000, output_tokens: 500 } }) as unknown as Message),
  };
}

const limits = { dailyBudgetUsd: 1, attemptsPerMinute: 100, maxConcurrent: 10 };
const SHARED = sharedPoolUsd(limits.dailyBudgetUsd);

async function drain(iterable: AsyncIterable<unknown>) {
  for await (const _ of iterable) {
    // consume
  }
}

function gateAt(spent: number, calls = fakeCalls(), overrides: Partial<typeof limits> = {}) {
  const ledger = createMemorySpendLedger();
  if (spent > 0) ledger.record(spent, NOW);
  return { ledger, calls, gate: createGatedAnthropic(calls, { ...limits, ...overrides }, ledger, () => NOW) };
}

describe("GatedAnthropic: charging", () => {
  it("charges a streamed reply's real cost from the usage events", async () => {
    const { gate, ledger } = gateAt(0);
    await drain(await gate.stream(params, opts()));
    expect(ledger.spentToday(NOW)).toBeCloseTo(REPLY_USD);
    expect(gate.shareUsedToday()).toBeCloseTo(REPLY_USD / SHARED);
  });

  it("prefers the final delta's input and cache counts, which are cumulative", async () => {
    const { gate, ledger } = gateAt(0, fakeCalls([start(1_000), delta(500, { input_tokens: 2_000 })]));
    await drain(await gate.stream(params, opts()));
    expect(ledger.spentToday(NOW)).toBeCloseTo(0.004 + 0.005);
  });

  it("charges a single response's cost, and passes the request options through without its own", async () => {
    const { gate, ledger, calls } = gateAt(0);
    await gate.create(params, { ...opts("new", "c1", "n1", "screening"), timeout: 2000 });
    expect(ledger.spentToday(NOW)).toBeCloseTo(REPLY_USD);
    expect(vi.mocked(calls.create).mock.calls[0]?.[1]).toEqual({ maxRetries: 0, timeout: 2000 });
  });

  it("charges an abandoned stream for what it used so far", async () => {
    const { gate, ledger } = gateAt(0, fakeCalls([start(1_000), delta(0), delta(0)]));
    const stream = (await gate.stream(params, opts()))[Symbol.asyncIterator]();
    await stream.next();
    await stream.return?.(undefined);
    expect(ledger.spentToday(NOW)).toBeCloseTo(0.002);
  });

  it("releases a stream's hold and slot even if it's closed before anyone reads it", async () => {
    const { gate } = gateAt(0, fakeCalls(), { maxConcurrent: 1 });
    const unread = (await gate.stream(params, opts("crisis")))[Symbol.asyncIterator]();
    expect(gate.shareUsedToday()).toBeCloseTo(HOLD / SHARED);
    await unread.return?.(undefined);
    expect(gate.shareUsedToday()).toBe(0);
    await expect(gate.stream(params, opts("crisis"))).resolves.toBeDefined();
  });

  it("reads usage that a stream never reported as zero", () => {
    expect(usageOf(undefined, 5)).toEqual({ input: 0, cacheWrite: 0, cacheRead: 0, output: 5 });
  });

  it("measures a request's text: the system prompt as a string or blocks, and every message", () => {
    expect(
      requestSize({
        system: [{ type: "text", text: "abc" }],
        messages: [{ content: "de" }, { content: [{ type: "text", text: "f" }, { type: "image" }] }],
      }),
    ).toEqual({ characters: 6, messages: 3 });
    expect(requestSize({ system: "ab", messages: [] })).toEqual({ characters: 2, messages: 1 });
  });
});

describe("GatedAnthropic: the budget", () => {
  it("lets ongoing conversations spend the whole shared pool, then keeps the reserve from them", async () => {
    const before = gateAt(SHARED - HOLD - 0.001);
    await expect(before.gate.stream(params, opts("ongoing"))).resolves.toBeDefined();
    const after = gateAt(SHARED - HOLD / 2);
    await expect(after.gate.stream(params, opts("ongoing"))).rejects.toEqual(new GateClosedError("budget"));
    await expect(after.gate.stream(params, opts("crisis"))).resolves.toBeDefined();
  });

  it("counts calls still running, so many calls at the edge can't overshoot", async () => {
    const { gate } = gateAt(SHARED - HOLD * 1.8);
    const first = await gate.stream(params, opts("new", "a"));
    await expect(gate.stream(params, opts("new", "b"))).rejects.toEqual(new GateClosedError("budget"));
    await drain(first); // settles at its real, smaller cost, which leaves room again
    await expect(gate.stream(params, opts("new", "b"))).resolves.toBeDefined();
  });

  /** Crisis replies from one conversation until the gate refuses; how many it allowed. */
  async function repliesUntilRefused(gate: GatedCalls, conversationId: string, networkKey: string) {
    for (let count = 0; count < 100; count += 1) {
      try {
        await drain(await gate.stream(params, opts("crisis", conversationId, networkKey)));
      } catch (error) {
        expect(error).toEqual(new GateClosedError("budget"));
        return count;
      }
    }
    throw new Error("never refused");
  }
  const CAP = RESERVE_CAP_SHARE * (1 - SHARED);

  it("charges a crisis conversation's reserve use to it through its own replies, and caps it", async () => {
    const { gate, ledger } = gateAt(SHARED);
    const replies = await repliesUntilRefused(gate, "c9", "n1");
    expect(replies).toBe(Math.ceil(CAP / REPLY_USD));
    const used = ledger.reserveToday(NOW, { conversationId: "c9", networkKey: "n1" }).conversation;
    expect(used).toBeCloseTo(replies * REPLY_USD);
    // Over the cap by less than one reply: the worst case of checking real costs.
    expect(used - CAP).toBeLessThan(REPLY_USD);
  });

  it("caps a network too, so dropping the token to start a new conversation doesn't reset it", async () => {
    const { gate } = gateAt(SHARED);
    await repliesUntilRefused(gate, "c9", "n1");
    await expect(gate.stream(params, opts("crisis", "fresh", "n1"))).rejects.toEqual(
      new GateClosedError("budget"),
    );
    await expect(gate.stream(params, opts("crisis", "fresh", "n2"))).resolves.toBeDefined();
  });

  it("runs one reserve reply at a time per conversation and per network", async () => {
    const { gate } = gateAt(SHARED);
    const running = await gate.stream(params, opts("crisis", "c9", "n1"));
    for (const [conversation, network] of [
      ["c9", "n2"],
      ["c8", "n1"],
    ] as const) {
      await expect(gate.stream(params, opts("crisis", conversation, network))).rejects.toEqual(
        new GateClosedError("budget"),
      );
    }
    await expect(gate.stream(params, opts("crisis", "c7", "n3"))).resolves.toBeDefined();
    await drain(running);
    await expect(gate.stream(params, opts("crisis", "c9", "n1"))).resolves.toBeDefined();
  });

  it("lets the safety check run from its share of the reserve for anyone, counting running checks", async () => {
    const { gate, ledger } = gateAt(SHARED);
    const check = await gate.stream(params, opts("new", "c1", "n1", "screening"));
    await drain(check);
    expect(ledger.reserveToday(NOW, { conversationId: "c1", networkKey: "n1" })).toEqual({
      conversation: 0,
      network: 0,
      screening: expect.closeTo(REPLY_USD, 9),
    });
    await expect(gate.stream(params, opts("new", "c1", "n1", "reply"))).rejects.toEqual(
      new GateClosedError("budget"),
    );
  });
});

describe("GatedAnthropic: rate and concurrency", () => {
  it("limits attempts per minute, counting the SDK's retries, with a share kept for crisis", async () => {
    const { gate } = gateAt(0, fakeCalls(), { attemptsPerMinute: 10 });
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
      { ...limits, attemptsPerMinute: 1 },
      createMemorySpendLedger(),
      () => now,
    );
    await drain(await gate.stream(params, opts("crisis")));
    now = new Date(NOW.getTime() + 61_000);
    await expect(gate.stream(params, opts("crisis"))).resolves.toBeDefined();
  });

  it("limits calls at once, and frees the slot when a call ends or fails", async () => {
    const { gate, calls } = gateAt(0, fakeCalls(), { maxConcurrent: 1 });
    const open = await gate.stream(params, opts("crisis"));
    await expect(gate.stream(params, opts("crisis"))).rejects.toEqual(new GateClosedError("concurrency"));
    await drain(open);
    vi.mocked(calls.stream).mockRejectedValueOnce(new Error("network"));
    await expect(gate.stream(params, opts("crisis"))).rejects.toThrow("network");
    vi.mocked(calls.create).mockRejectedValueOnce(new Error("network"));
    await expect(gate.create(params, opts("crisis"))).rejects.toThrow("network");
    await expect(gate.stream(params, opts("crisis"))).resolves.toBeDefined();
    expect(gate.shareUsedToday()).toBeCloseTo((REPLY_USD + HOLD) / SHARED);
  });
});
