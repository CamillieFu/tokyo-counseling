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
import { APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import {
  CONVERSATION_RESERVE_SHARE,
  NETWORK_RESERVE_SHARE,
  sharedPoolUsd,
  worstCaseCostUsd,
} from "@/core/spend/budget";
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

const textDelta = (text: string) =>
  ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }) as RawMessageStreamEvent;
/** The input part of HOLD: what a call is charged when it ends before reporting its usage. */
const HOLD_INPUT = worstCaseCostUsd({ characters: 984, messages: 2, maxTokens: 0 }, { input: 2, output: 10 });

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

  it("charges a reply stopped before its final usage for the text it streamed", async () => {
    const { gate, ledger } = gateAt(0, fakeCalls([start(1_000), textDelta("x".repeat(400)), delta(500)]));
    const stream = (await gate.stream(params, opts()))[Symbol.asyncIterator]();
    await stream.next();
    await stream.next();
    await stream.return?.(undefined);
    // 1,000 input × $2 + 400 characters as output tokens × $10, per million.
    expect(ledger.spentToday(NOW)).toBeCloseTo(0.002 + 0.004);
  });

  it.each([
    ["a timeout", new APIConnectionTimeoutError(), true],
    ["an abort after sending", new APIUserAbortError(), true],
    ["a server error", new APIError(529, undefined, "overloaded", new Headers()), true],
    ["a rejection before processing", new APIError(429, undefined, "rate limited", new Headers()), false],
    ["a bad request", new APIError(400, undefined, "bad", new Headers()), false],
  ])("charges a failed call after %s: input estimate %s", async (_name, error, charged) => {
    const { gate, ledger, calls } = gateAt(0);
    vi.mocked(calls.create).mockRejectedValueOnce(error);
    vi.mocked(calls.stream).mockRejectedValueOnce(error);
    await expect(gate.create(params, opts())).rejects.toBe(error);
    await expect(gate.stream(params, opts())).rejects.toBe(error);
    expect(ledger.spentToday(NOW)).toBeCloseTo(charged ? 2 * HOLD_INPUT : 0);
    expect(gate.shareUsedToday()).toBeCloseTo(charged ? (2 * HOLD_INPUT) / SHARED : 0);
  });

  it("releases an unread stream that is thrown into, and survives a request that fails to close", async () => {
    const calls = fakeCalls();
    vi.mocked(calls.stream).mockImplementationOnce(
      async () =>
        ({
          [Symbol.asyncIterator]: () => ({
            next: vi.fn(),
            return: () => {
              throw new Error("already closed");
            },
          }),
        }) as unknown as AsyncIterable<RawMessageStreamEvent>,
    );
    const { gate, ledger } = gateAt(0, calls);
    const unread = (await gate.stream(params, opts()))[Symbol.asyncIterator]();
    await expect(unread.throw?.(new Error("stop"))).rejects.toThrow("stop");
    expect(ledger.spentToday(NOW)).toBeCloseTo(HOLD_INPUT);
    expect(gate.shareUsedToday()).toBeCloseTo(HOLD_INPUT / SHARED);
  });

  it("charges a stream that never reported its input at the input's estimate", async () => {
    const { gate, ledger } = gateAt(0, fakeCalls([]));
    await drain(await gate.stream(params, opts()));
    expect(ledger.spentToday(NOW)).toBeCloseTo(HOLD_INPUT);
  });

  it("closes a stream nobody reads, releasing its slot and charging the input it may have used", async () => {
    const close = vi.fn(async () => ({ done: true as const, value: undefined }));
    const calls = fakeCalls();
    vi.mocked(calls.stream).mockImplementationOnce(
      async () =>
        ({
          [Symbol.asyncIterator]: () => ({ next: vi.fn(), return: close }),
        }) as unknown as AsyncIterable<RawMessageStreamEvent>,
    );
    const { gate, ledger } = gateAt(0, calls, { maxConcurrent: 1 });
    const unread = (await gate.stream(params, opts("crisis")))[Symbol.asyncIterator]();
    expect(gate.shareUsedToday()).toBeCloseTo(HOLD / SHARED);
    await unread.return?.(undefined);
    expect(ledger.spentToday(NOW)).toBeCloseTo(HOLD_INPUT);
    expect(gate.shareUsedToday()).toBeCloseTo(HOLD_INPUT / SHARED);
    await expect(gate.stream(params, opts("crisis"))).resolves.toBeDefined();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("closes the request behind a stream abandoned part-way", async () => {
    let closed = false;
    const calls = fakeCalls();
    vi.mocked(calls.stream).mockImplementationOnce(async () =>
      (async function* () {
        try {
          yield* REPLY;
        } finally {
          closed = true;
        }
      })(),
    );
    const { gate } = gateAt(0, calls);
    const stream = (await gate.stream(params, opts()))[Symbol.asyncIterator]();
    await stream.next();
    await stream.return?.(undefined);
    expect(closed).toBe(true);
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
  const CAP = CONVERSATION_RESERVE_SHARE * (1 - SHARED);
  const NETWORK_CAP = NETWORK_RESERVE_SHARE * (1 - SHARED);

  it("charges a crisis conversation's reserve use to it through its own replies, and caps it", async () => {
    const { gate, ledger } = gateAt(SHARED);
    const replies = await repliesUntilRefused(gate, "c9", "n1");
    expect(replies).toBe(Math.ceil(CAP / REPLY_USD));
    const used = ledger.reserveToday(NOW, { conversationId: "c9", networkKey: "n1" }).conversation;
    expect(used).toBeCloseTo(replies * REPLY_USD);
    // Over the cap by less than one reply: the worst case of checking real costs.
    expect(used - CAP).toBeLessThan(REPLY_USD);
  });

  it("caps a network more loosely, so several people can share it but a new token doesn't reset it", async () => {
    const { gate } = gateAt(SHARED);
    const first = await repliesUntilRefused(gate, "c9", "n1");
    const second = await repliesUntilRefused(gate, "c8", "n1");
    expect(second).toBeGreaterThan(0);
    expect((first + second) * REPLY_USD - NETWORK_CAP).toBeLessThan(REPLY_USD);
    await expect(gate.stream(params, opts("crisis", "fresh", "n1"))).rejects.toEqual(
      new GateClosedError("budget"),
    );
    await expect(gate.stream(params, opts("crisis", "fresh", "n2"))).resolves.toBeDefined();
  });

  it("counts running replies against the network cap, so many conversations at once can't pass it", async () => {
    const { gate } = gateAt(SHARED);
    const running = [];
    for (let i = 0; i < 100; i += 1) {
      try {
        running.push(await gate.stream(params, opts("crisis", `c${i}`, "n1")));
      } catch (error) {
        expect(error).toEqual(new GateClosedError("budget"));
        break;
      }
    }
    // Every running hold is counted: the network's holds stay within one reply of its cap.
    expect(running.length * HOLD - NETWORK_CAP).toBeLessThan(HOLD);
    expect(running.length).toBeGreaterThan(1);
    for (const stream of running) await drain(stream);
  });

  it("runs one reserve reply at a time per conversation, while others on its network go on", async () => {
    const { gate } = gateAt(SHARED);
    const running = await gate.stream(params, opts("crisis", "c9", "n1"));
    await expect(gate.stream(params, opts("crisis", "c9", "n2"))).rejects.toEqual(
      new GateClosedError("budget"),
    );
    await expect(gate.stream(params, opts("crisis", "c8", "n1"))).resolves.toBeDefined();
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
      networkScreening: expect.closeTo(REPLY_USD, 9),
    });
    await expect(gate.stream(params, opts("new", "c1", "n1", "reply"))).rejects.toEqual(
      new GateClosedError("budget"),
    );
  });

  it("caps one network's safety checks at a quarter of their share, so others still get theirs", async () => {
    const { gate } = gateAt(SHARED);
    await drain(await gate.stream(params, opts("new", "c1", "n1", "screening")));
    await expect(gate.stream(params, opts("new", "c2", "n1", "screening"))).rejects.toEqual(
      new GateClosedError("budget"),
    );
    await expect(gate.stream(params, opts("new", "c3", "n2", "screening"))).resolves.toBeDefined();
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

  it("never refuses a safety check for concurrency, and doesn't count checks against replies", async () => {
    const { gate } = gateAt(0, fakeCalls(), { maxConcurrent: 3 });
    const running = await Promise.all([0, 1].map((i) => gate.stream(params, opts("crisis", `c${i}`))));
    const check = await gate.stream(params, opts("new", "c2", "n1", "screening"));
    await expect(gate.stream(params, opts("crisis", "c3"))).resolves.toBeDefined();
    await expect(gate.stream(params, opts("crisis", "c4"))).rejects.toEqual(
      new GateClosedError("concurrency"),
    );
    for (const stream of [...running, check]) await drain(stream);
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
    // Each failed call is charged its input estimate: it may have been processed.
    expect(gate.shareUsedToday()).toBeCloseTo((REPLY_USD + 2 * HOLD_INPUT + HOLD) / SHARED);
  });

  it("counts safety checks in their own per-minute window, so busy replies never block the check", async () => {
    const { gate } = gateAt(0, fakeCalls(), { attemptsPerMinute: 20 });
    for (let i = 0; i < 9; i += 1)
      await drain(await gate.stream(params, { ...opts("new", `c${i}`), maxRetries: 1 }));
    await expect(gate.stream(params, { ...opts("new", "c9"), maxRetries: 1 })).rejects.toEqual(
      new GateClosedError("rate"),
    );
    await expect(gate.create(params, opts("new", "c9", "n1", "screening"))).resolves.toBeDefined();
  });

  it("keeps an ordinary turn's safety check to the ordinary rate share, leaving room for crisis replies", async () => {
    const { gate } = gateAt(0, fakeCalls(), { attemptsPerMinute: 20 });
    for (let i = 0; i < 18; i += 1) await gate.create(params, opts("new", `c${i}`, "n1", "screening"));
    await expect(gate.create(params, opts("new", "c18", "n1", "screening"))).rejects.toEqual(
      new GateClosedError("rate"),
    );
    await expect(gate.stream(params, { ...opts("crisis", "c19"), maxRetries: 1 })).resolves.toBeDefined();
  });
});

describe("GatedAnthropic: the ledger's capacity (06 §8)", () => {
  const withCapacity = (capacity: number, spent: number) => {
    const ledger = { ...createMemorySpendLedger(), capacity: () => capacity };
    if (spent > 0) ledger.record(spent, NOW);
    return createGatedAnthropic(fakeCalls(), limits, ledger, () => NOW);
  };

  it("scales the day's budget by it: the same spend is ten times the share at a tenth of D", () => {
    expect(withCapacity(0.1, 0.05).shareUsedToday()).toBeCloseTo((10 * 0.05) / SHARED);
  });

  it("with no capacity at all (every slot held), counts the budget as fully used", () => {
    expect(withCapacity(0, 0).shareUsedToday()).toBe(1);
  });
});
