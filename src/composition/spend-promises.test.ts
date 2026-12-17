import type { Message, RawMessageStreamEvent } from "@anthropic-ai/sdk/resources/messages/messages";
import { describe, expect, it } from "vitest";
import { createAnthropicChatModel } from "@/adapters/anthropic/chat-model";
import type { AnthropicCalls } from "@/adapters/anthropic/client";
import { createGatedAnthropic } from "@/adapters/anthropic/gated";
import { DEFAULT_CHAT_MODEL, DEFAULT_CLASSIFIER_MODEL } from "@/composition/models";
import { createAnthropicSafetyClassifier } from "@/adapters/anthropic/safety-classifier";
import { createHmacTokenSigner, parseSigningKeys } from "@/adapters/crypto/hmac-token-signer";
import { createMemoryRateLimitStore } from "@/adapters/memory/memory-rate-limit-store";
import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";
import { NO_METRICS } from "@/adapters/observability/stdout-metrics";
import { sendMessage, type SendMessageDeps } from "@/application/send-message";
import { SUPPORT_RESOURCES } from "@/content/support-resources";
import { detectSignals } from "@/core/chat/turn";
import type { ChatEvent, ChatMessage, ErrorCode } from "@/core/contracts/chat";
import { dailyBudgetUsd, sharedPoolUsd } from "@/core/spend/budget";

// The spending ceiling's promises (06 §8), checked end to end across a simulated day: the real use
// case, gate, ledger, rate limits, signer and Claude adapters. Only Claude's HTTP calls are stood in
// for, with replies whose usage grows with the request, so the gate's own charging moves the day.
//
// 1. Nobody in crisis is stopped by the budget: replies until their share of the reserve is used, then
//    calm words and every contact; never "can't connect".
// 2. Ongoing conversations get four messages a minute between 90% and 100% of the shared pool.
// 3. Every message the server accepts is screened by the classifier, even while Hidamari rests.
// 4. The day's spend, counting calls still running, never passes the daily budget.

/** The design's production figures (06 §8): B = $500 a month across T = 6 tasks. */
const BUDGET = dailyBudgetUsd(500, 6);
const POOL = sharedPoolUsd(BUDGET);
/** Words the crisis rules don't catch, but the classifier does. */
const INDIRECT = "ずっと遠くへ行きたいな";

const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((block: { text?: string }) => block.text ?? "").join("")
      : "";

/** Claude's HTTP calls: usage under the gate's estimate (half a token per character), like real text. */
function fakeClaude(onCall: (kind: "reply" | "screening") => void): AnthropicCalls {
  const inputTokens = (params: { system?: unknown; messages: { content: unknown }[] }) =>
    Math.ceil((textOf(params.system) + params.messages.map((m) => textOf(m.content)).join("")).length / 2);
  return {
    async stream(params) {
      onCall("reply");
      const input = inputTokens(params);
      return (async function* () {
        yield { type: "message_start", message: { usage: { input_tokens: input } } } as RawMessageStreamEvent;
        yield {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "うん、聞いてるよ。" },
        } as RawMessageStreamEvent;
        yield {
          type: "message_delta",
          delta: { stop_reason: "end_turn" },
          usage: { output_tokens: 300 },
        } as unknown as RawMessageStreamEvent;
      })();
    },
    async create(params) {
      onCall("screening");
      const conversation = textOf(params.messages[0]?.content);
      const categories = conversation.includes("遠くへ行きたい") ? ["self_harm"] : [];
      return {
        content: [{ type: "text", text: JSON.stringify({ categories, minor_likely: false }) }],
        stop_reason: "end_turn",
        stop_details: null,
        usage: { input_tokens: inputTokens(params), output_tokens: 20 },
      } as unknown as Message;
    },
  };
}

type Outcome = "replied" | "rate_limited" | ErrorCode;

function simulatedDay() {
  let clock = Date.parse("2026-12-17T00:00:00Z");
  const calls = { reply: 0, screening: 0 };
  const ledger = createMemorySpendLedger();
  const gate = createGatedAnthropic(
    fakeClaude((kind) => (calls[kind] += 1)),
    { dailyBudgetUsd: BUDGET, attemptsPerMinute: 10_000, maxConcurrent: 50 },
    ledger,
    () => new Date(clock),
  );
  let ids = 0;
  const deps: SendMessageDeps = {
    chatModel: createAnthropicChatModel({ calls: gate, model: DEFAULT_CHAT_MODEL, metrics: NO_METRICS }),
    classifier: createAnthropicSafetyClassifier({
      calls: gate,
      model: DEFAULT_CLASSIFIER_MODEL,
      metrics: NO_METRICS,
    }),
    rateLimits: createMemoryRateLimitStore(),
    fallbackRateLimits: createMemoryRateLimitStore(),
    signer: createHmacTokenSigner(parseSigningKeys(`k1:${Buffer.alloc(32, 7).toString("base64")}`)),
    spend: gate,
    supportResources: SUPPORT_RESOURCES,
    libraryVersion: "2026.12.1",
    now: () => Math.floor(clock / 1000),
    newConversationId: () => `cid-${(ids += 1)}`,
  };

  /** One person's conversation, carried the way the browser carries it. */
  function person(network: string) {
    const history: ChatMessage[] = [];
    let state: string | undefined;
    async function turn(text: string): Promise<Outcome> {
      const result = await sendMessage(deps, {
        request: {
          messages: [...history, { role: "user", content: text }],
          locale: "ja",
          ...(state ? { state } : {}),
        },
        networkKey: network,
        signal: new AbortController().signal,
      });
      if (result.kind === "rate_limited") return "rate_limited";
      if (result.kind === "resting") {
        expect(result.support.show).toBe(true);
        state = result.state;
        return "resting";
      }
      const events: ChatEvent[] = [];
      for await (const event of result.events) events.push(event);
      let reply = "";
      for (const event of events) {
        if ("state" in event) state = event.state;
        if (event.type === "text") reply += event.delta;
        if (event.type === "error") return event.code;
        if (event.type === "done" && event.sig) {
          history.push(
            { role: "user", content: text },
            { role: "assistant", content: reply, sig: event.sig },
          );
          return "replied";
        }
      }
      throw new Error(`a turn ended without done or error: ${events.map((e) => e.type).join(",")}`);
    }

    return {
      async say(text: string): Promise<Outcome> {
        const screened = calls.screening;
        const outcome = await turn(text);
        // Promise 3: a message the server accepts (anything but a rate limit) is screened.
        if (outcome !== "rate_limited") expect(calls.screening).toBe(screened + 1);
        // Promise 4, at every step.
        expect(ledger.spentToday(new Date(clock))).toBeLessThanOrEqual(BUDGET);
        return outcome;
      },
    };
  }

  return {
    calls,
    person,
    share: () => gate.shareUsedToday(),
    spent: () => ledger.spentToday(new Date(clock)),
    tick: (seconds: number) => (clock += seconds * 1000),
  };
}

describe("the spending ceiling's promises, across a simulated day (06 §8)", () => {
  it("keeps every promise as the day's budget runs from 0% to its end", async () => {
    const day = simulatedDay();
    let networks = 0;
    const stranger = () => day.person(`net-${(networks += 1)}`);

    // Regulars who start early and keep talking all day.
    const regulars = Array.from({ length: 40 }, stranger);
    for (const regular of regulars) {
      expect(await regular.say("こんばんは")).toBe("replied");
      day.tick(1);
    }

    // Up to 70% of the pool, everyone gets a reply.
    while (day.share() < 0.7) {
      expect(await stranger().say("ちょっと話したくて")).toBe("replied");
      day.tick(2);
    }

    // From 70% new conversations slow down; from 90% they rest, with every contact, and are still screened.
    while (day.share() < 0.9) {
      expect(await stranger().say("ちょっと話したくて")).toBe("replied");
      day.tick(2);
    }
    expect(await stranger().say("ちょっと話したくて")).toBe("resting");

    // Promise 2: between 90% and 100%, an ongoing conversation gets four messages a minute.
    const [regular] = regulars;
    if (!regular) throw new Error("no regulars");
    const minute = [];
    for (let i = 0; i < 5; i += 1) {
      minute.push(await regular.say("聞いてくれる？"));
      day.tick(5);
    }
    expect(minute).toEqual(["replied", "replied", "replied", "replied", "rate_limited"]);
    day.tick(60);
    expect(await regular.say("また来たよ")).toBe("replied");

    // Promise 3 while resting: indirect crisis words still reach the classifier, and through it, a reply.
    expect(detectSignals([{ role: "user", content: INDIRECT }])).toEqual([]);
    expect(await stranger().say(INDIRECT)).toBe("replied");

    // Regulars use up the pool; past it they rest calmly, never "can't connect".
    const seen = new Set<Outcome>();
    for (let round = 0; seen.size === 0 || !seen.has("resting"); round += 1) {
      for (const each of regulars) {
        const outcome = await each.say("もう少しだけ");
        expect(["replied", "rate_limited", "resting"]).toContain(outcome);
        if (outcome === "resting") seen.add(outcome);
        day.tick(2);
      }
      expect(round).toBeLessThan(200);
    }

    // Promise 1: crisis conversations go on into the reserve: replies until their share is used,
    // then calm words and every contact, never a connection error.
    const crisisOutcomes = new Set<Outcome>();
    for (let person = 0; person < 30 && day.spent() < BUDGET * 0.999; person += 1) {
      const someone = stranger();
      for (let message = 0; message < 40; message += 1) {
        const outcome = await someone.say("死にたい");
        expect(["replied", "resting_crisis"]).toContain(outcome);
        crisisOutcomes.add(outcome);
        day.tick(3);
        if (outcome === "resting_crisis") break;
      }
    }
    expect(crisisOutcomes).toEqual(new Set(["replied", "resting_crisis"]));
    expect(day.spent()).toBeGreaterThan(POOL);
    expect(day.spent()).toBeLessThanOrEqual(BUDGET);
  });
});
