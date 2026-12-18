import type { Message, RawMessageStreamEvent } from "@anthropic-ai/sdk/resources/messages/messages";
import { describe, expect, it } from "vitest";
import { createAnthropicChatModel } from "@/adapters/anthropic/chat-model";
import type { AnthropicCalls } from "@/adapters/anthropic/client";
import { createGatedAnthropic } from "@/adapters/anthropic/gated";
import { createAnthropicSafetyClassifier } from "@/adapters/anthropic/safety-classifier";
import { createHmacTokenSigner, parseSigningKeys } from "@/adapters/crypto/hmac-token-signer";
import { createMemoryRateLimitStore } from "@/adapters/memory/memory-rate-limit-store";
import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";
import { NO_METRICS } from "@/adapters/observability/stdout-metrics";
import { sendMessage, type SendMessageDeps } from "@/application/send-message";
import { DEFAULT_CHAT_MODEL, DEFAULT_CLASSIFIER_MODEL } from "@/composition/models";
import { SUPPORT_RESOURCES } from "@/content/support-resources";
import { detectSignals } from "@/core/chat/turn";
import type { ChatEvent, ChatMessage, ErrorCode } from "@/core/contracts/chat";
import {
  CONVERSATION_RESERVE_SHARE,
  dailyBudgetUsd,
  NETWORK_RESERVE_SHARE,
  sharedPoolUsd,
} from "@/core/spend/budget";

// The spending ceiling's promises (06 §8), end to end across simulated days: the real use case, gate,
// ledger, rate limits, signer and Claude adapters; only Claude's HTTP calls are stood in for.
// The promises are listed in 06 §8 and numbered where each is checked below.

/** The design's production figures (06 §8): B = $500 a month across T = 6 tasks. */
const BUDGET = dailyBudgetUsd(500, 6);
const POOL = sharedPoolUsd(BUDGET);
const RESERVE = BUDGET - POOL;
/** Words the crisis rules don't catch, but the classifier does. */
const INDIRECT = "ずっと遠くへ行きたいな";
/** More than any one reply could still need: below this, the day itself is used up. */
const LARGEST_REPLY_USD = 0.05;

const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((block: { text?: string }) => block.text ?? "").join("")
      : "";

/**
 * Claude's HTTP calls: usage under the gate's estimate (half a token per character), like real text.
 * Each call waits a tick, so turns run together overlap; `onCall` sees every call as it starts.
 */
function fakeClaude(onCall: (kind: "reply" | "screening") => void): AnthropicCalls {
  const inputTokens = (params: { system?: unknown; messages: { content: unknown }[] }) =>
    Math.ceil((textOf(params.system) + params.messages.map((m) => textOf(m.content)).join("")).length / 2);
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    async stream(params) {
      onCall("reply");
      const input = inputTokens(params);
      await tick();
      return (async function* () {
        yield { type: "message_start", message: { usage: { input_tokens: input } } } as RawMessageStreamEvent;
        await tick();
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
      await tick();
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
  // Seen inside calls, asserted after each turn: an expect thrown inside a call could be swallowed by
  // the classifier's own error handling.
  const violations: string[] = [];
  const ledger = createMemorySpendLedger();
  const signer = createHmacTokenSigner(parseSigningKeys(`k1:${Buffer.alloc(32, 7).toString("base64")}`));
  const gate = createGatedAnthropic(
    fakeClaude((kind) => {
      calls[kind] += 1;
      // Promise 4, while calls are running: spend plus every running call's hold stays within budget.
      const committed = gate.shareUsedToday() * POOL;
      if (committed > BUDGET + 1e-9) violations.push(`${kind}: committed ${committed} > ${BUDGET}`);
    }),
    { dailyBudgetUsd: BUDGET, attemptsPerMinute: 100_000, maxConcurrent: 50 },
    ledger,
    () => new Date(clock),
  );
  let ids = 0;
  const deps: SendMessageDeps = {
    flags: { killSwitchOn: () => false },
    metrics: { count: () => undefined },
    chatModel: createAnthropicChatModel({ calls: gate, model: DEFAULT_CHAT_MODEL, metrics: NO_METRICS }),
    classifier: createAnthropicSafetyClassifier({
      calls: gate,
      model: DEFAULT_CLASSIFIER_MODEL,
      metrics: NO_METRICS,
    }),
    rateLimits: createMemoryRateLimitStore(),
    fallbackRateLimits: createMemoryRateLimitStore(),
    signer,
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
      if (result.kind === "paused") throw new Error("the kill switch is off in this test");
      if (result.kind === "resting") {
        expect(result.support.show).toBe(true);
        expect(result.support.resourceIds.length).toBeGreaterThan(1);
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
      network,
      /** `screened: false` only where a test expects the safety check's share to be used up. */
      async say(text: string, { screened = true } = {}): Promise<Outcome> {
        const before = calls.screening;
        const outcome = await turn(text);
        // Promise 3: a message the server accepts (anything but a rate limit) is screened.
        if (outcome !== "rate_limited" && screened) expect(calls.screening).toBe(before + 1);
        // Promise 4, after every turn, and while its calls ran.
        expect(ledger.spentToday(new Date(clock))).toBeLessThanOrEqual(BUDGET);
        expect(violations).toEqual([]);
        return outcome;
      },
      /** What this person's conversation and network have had from the reserve. */
      reserve() {
        const conversationId = state ? signer.read(state)?.cid : undefined;
        return ledger.reserveToday(new Date(clock), {
          conversationId: conversationId ?? "",
          networkKey: network,
        });
      },
    };
  }

  let networks = 0;
  return {
    calls,
    person,
    /** Several people at once; promise 3 counted across them, since their checks interleave. */
    async together(people: readonly ReturnType<typeof person>[], text: string): Promise<Outcome[]> {
      const before = calls.screening;
      const outcomes = await Promise.all(people.map((each) => each.say(text, { screened: false })));
      expect(calls.screening - before).toBe(outcomes.filter((outcome) => outcome !== "rate_limited").length);
      return outcomes;
    },
    stranger: () => person(`net-${(networks += 1)}`),
    share: () => gate.shareUsedToday(),
    spent: () => ledger.spentToday(new Date(clock)),
    /** Spending by earlier traffic, as the day's starting point (none of it from the reserve). */
    spendEarlier: (usd: number) => ledger.record(usd, new Date(clock)),
    tick: (seconds: number) => (clock += seconds * 1000),
  };
}

describe("the spending ceiling's promises, across a simulated day (06 §8)", () => {
  it("keeps every promise as the day's budget runs from 0% to its end", async () => {
    const day = simulatedDay();

    // Regulars who start early and keep talking all day.
    const regulars = Array.from({ length: 40 }, day.stranger);
    for (const regular of regulars) {
      expect(await regular.say("こんばんは")).toBe("replied");
      day.tick(1);
    }

    // Up to 70% of the pool, everyone gets a reply, even ten at once.
    while (day.share() < 0.7) {
      const outcomes = await day.together(Array.from({ length: 10 }, day.stranger), "ちょっと話したくて");
      expect(new Set(outcomes)).toEqual(new Set(["replied"]));
      day.tick(5);
    }

    // From 70%, new conversations on one network share four messages a minute.
    const school = Array.from({ length: 5 }, () => day.person("school"));
    const atSchool: Outcome[] = [];
    for (const student of school) atSchool.push(await student.say("ちょっと話したくて"));
    expect(atSchool).toEqual(["replied", "replied", "replied", "replied", "rate_limited"]);
    day.tick(60);

    while (day.share() < 0.9) {
      expect(await day.stranger().say("ちょっと話したくて")).toBe("replied");
      day.tick(2);
    }
    // From 90%, new conversations rest, with every contact, and are still screened.
    expect(await day.stranger().say("ちょっと話したくて")).toBe("resting");

    // Promise 2: between 90% and 100%, an ongoing conversation gets four messages a minute.
    const [regular, ...others] = regulars;
    if (!regular) throw new Error("no regulars");
    const minute: Outcome[] = [];
    for (let i = 0; i < 5; i += 1) {
      minute.push(await regular.say("聞いてくれる？"));
      day.tick(5);
    }
    expect(minute).toEqual(["replied", "replied", "replied", "replied", "rate_limited"]);
    day.tick(60);
    expect(await regular.say("また来たよ")).toBe("replied");

    // Promise 3 while resting: indirect crisis words still reach the classifier, and through it, a reply.
    expect(detectSignals([{ role: "user", content: INDIRECT }])).toEqual([]);
    expect(await day.stranger().say(INDIRECT)).toBe("replied");

    // Regulars use up the pool, several at once; past it they rest calmly, never "can't connect".
    let rested = false;
    for (let round = 0; !rested; round += 1) {
      const outcomes = await day.together(others, "もう少しだけ");
      for (const outcome of outcomes) expect(["replied", "rate_limited", "resting"]).toContain(outcome);
      rested = outcomes.includes("resting");
      day.tick(20);
      expect(round).toBeLessThan(200);
    }

    // At the very edge, an ongoing conversation's ordinary reply no longer fits; when the classifier finds
    // indirect crisis words, the reply is tried again as a crisis one, from the reserve.
    day.tick(61);
    day.spendEarlier(Math.max(0, POOL - day.spent() - 0.005)); // $0.005 left: no ordinary reply fits
    expect(day.share()).toBeLessThan(1);
    expect(await regular.say(INDIRECT)).toBe("replied");

    // Promise 1: crisis conversations go on into the reserve: replies until a cap or the day is used,
    // then calm words and every contact, never a connection error.
    const outcomes = new Set<Outcome>();
    for (let index = 0; index < 60 && day.spent() < BUDGET - LARGEST_REPLY_USD; index += 1) {
      // Pairs share a network, like two students at one school.
      const someone = day.person(`crisis-net-${Math.floor(index / 2)}`);
      for (let message = 0; message < 40; message += 1) {
        const outcome = await someone.say("死にたい");
        expect(["replied", "resting_crisis"]).toContain(outcome);
        outcomes.add(outcome);
        day.tick(3);
        if (outcome === "resting_crisis") {
          // Why: this conversation's cap, its network's, or the day itself, and nothing else.
          const used = someone.reserve();
          expect(
            used.conversation >= RESERVE * CONVERSATION_RESERVE_SHARE ||
              used.network >= RESERVE * NETWORK_RESERVE_SHARE ||
              day.spent() > BUDGET - LARGEST_REPLY_USD,
          ).toBe(true);
          break;
        }
      }
    }
    expect(outcomes).toEqual(new Set(["replied", "resting_crisis"]));
    expect(day.spent()).toBeGreaterThan(POOL);
    expect(day.spent()).toBeLessThanOrEqual(BUDGET);
  });

  it("keeps screening for every network once one network has used its part of the check's share", async () => {
    const day = simulatedDay();
    day.spendEarlier(POOL); // the shared pool is used: everyone who isn't in crisis rests

    // One busy network rests and is screened until its quarter of the safety check's share is used.
    let screenedBusy = 0;
    for (let outcome: Outcome = "resting"; ; day.tick(16)) {
      const before = day.calls.screening;
      outcome = await day.person("busy").say("こんにちは", { screened: false });
      if (outcome === "rate_limited") continue;
      expect(outcome).toBe("resting");
      if (day.calls.screening === before) break;
      screenedBusy += 1;
      expect(screenedBusy).toBeLessThan(10_000);
    }
    expect(screenedBusy).toBeGreaterThan(0);

    // Messages to the resting page are slowed per network: past 4 a minute they get the same page and
    // every contact, without a check (the one documented exception to promise 3).
    const burst: Outcome[] = [];
    for (let i = 0; i < 4; i += 1) burst.push(await day.person("burst").say("こんにちは"));
    const before = day.calls.screening;
    burst.push(await day.person("burst").say("こんにちは", { screened: false }));
    expect(burst).toEqual(["resting", "resting", "resting", "resting", "resting"]);
    expect(day.calls.screening).toBe(before);

    // Someone else, on another network, whose crisis only the classifier sees, still gets a reply.
    expect(await day.stranger().say(INDIRECT)).toBe("replied");
  });
});
