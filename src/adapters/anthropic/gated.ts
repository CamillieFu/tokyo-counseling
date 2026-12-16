import type { Message, RawMessageStreamEvent } from "@anthropic-ai/sdk/resources/messages/messages";
import type { AnthropicCalls, RequestOptions } from "@/adapters/anthropic/client";
import {
  CRISIS_RESERVE_SHARE,
  costUsd,
  maySpend,
  priceFor,
  type ModelPrice,
  type TokenUsage,
} from "@/core/spend/budget";
import type { CallBudget } from "@/ports/chat-model";
import type { SpendLedger } from "@/ports/spend-ledger";
import type { SpendStatus } from "@/ports/spend-status";

// GatedAnthropic (06 §8): every call passes the daily budget, attempts per minute and calls at once
// (each with a crisis reserve) and is charged its real cost, so a day's spend stays bounded.

export type GatedOptions = RequestOptions & { budget: CallBudget };

export interface GatedCalls {
  stream(
    params: Parameters<AnthropicCalls["stream"]>[0],
    options: GatedOptions,
  ): ReturnType<AnthropicCalls["stream"]>;
  create(
    params: Parameters<AnthropicCalls["create"]>[0],
    options: GatedOptions,
  ): ReturnType<AnthropicCalls["create"]>;
}

export class GateClosedError extends Error {
  constructor(readonly reason: "budget" | "rate" | "concurrency") {
    super(`Anthropic call refused by the spending gate (${reason})`);
    this.name = "GateClosedError";
  }
}

export interface GateLimits {
  dailyBudgetUsd: number;
  attemptsPerMinute: number;
  maxConcurrent: number;
  prices?: Readonly<Record<string, ModelPrice>>;
}

const MINUTE_MS = 60_000;

type StartUsage = {
  input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
};

/** Usage from a whole response, or from a stream's start (input) and latest delta (output so far). */
export function usageOf(start: StartUsage | undefined, outputTokens: number): TokenUsage {
  return {
    input: start?.input_tokens ?? 0,
    cacheWrite: start?.cache_creation_input_tokens ?? 0,
    cacheRead: start?.cache_read_input_tokens ?? 0,
    output: outputTokens,
  };
}

export function createGatedAnthropic(
  calls: AnthropicCalls,
  limits: GateLimits,
  ledger: SpendLedger,
  now: () => Date = () => new Date(),
): GatedCalls & SpendStatus {
  const attempts: number[] = []; // start times of attempts in the last minute
  let inFlight = 0;

  /** Every HTTP attempt counts, including the SDK's retries, so a call reserves 1 + maxRetries. */
  const admit = (budget: CallBudget, maxRetries = 0) => {
    const time = now();
    const crisis = budget.priority === "crisis";
    const allowed = (limit: number) => (crisis ? limit : limit * (1 - CRISIS_RESERVE_SHARE));
    if (
      !maySpend({
        priority: budget.priority,
        spentToday: ledger.spentToday(time),
        budget: limits.dailyBudgetUsd,
        reserveSpentByConversation: ledger.reserveSpentBy(budget.conversationId, time),
      })
    ) {
      throw new GateClosedError("budget");
    }
    while (attempts.length > 0 && (attempts[0] ?? 0) <= time.getTime() - MINUTE_MS) attempts.shift();
    const needed = 1 + maxRetries;
    if (attempts.length + needed > allowed(limits.attemptsPerMinute)) throw new GateClosedError("rate");
    if (inFlight + 1 > allowed(limits.maxConcurrent)) throw new GateClosedError("concurrency");
    for (let i = 0; i < needed; i += 1) attempts.push(time.getTime());
    inFlight += 1;
  };

  /** Charges a call's real cost; anything spent past the shared budget is taken from the reserve. */
  const charge = (model: string, usage: TokenUsage, budget: CallBudget) => {
    const time = now();
    const usd = costUsd(usage, priceFor(model, limits.prices));
    const intoReserve = ledger.spentToday(time) >= limits.dailyBudgetUsd * (1 - CRISIS_RESERVE_SHARE);
    ledger.record(
      usd,
      time,
      intoReserve && budget.priority === "crisis" ? { conversationId: budget.conversationId } : undefined,
    );
  };

  return {
    async stream(params, { budget, ...options }) {
      admit(budget, options.maxRetries);
      let events: AsyncIterable<RawMessageStreamEvent>;
      try {
        events = await calls.stream(params, options);
      } catch (error) {
        inFlight -= 1;
        throw error;
      }
      return (async function* () {
        let start: StartUsage | undefined;
        let output = 0;
        try {
          for await (const event of events) {
            if (event.type === "message_start") start = event.message.usage;
            if (event.type === "message_delta") output = event.usage.output_tokens;
            yield event;
          }
        } finally {
          // Charged however the stream ends (finished, failed, or abandoned): tokens used are tokens paid.
          inFlight -= 1;
          charge(params.model, usageOf(start, output), budget);
        }
      })();
    },

    async create(params, { budget, ...options }) {
      admit(budget, options.maxRetries);
      let response: Message;
      try {
        response = await calls.create(params, options);
      } finally {
        inFlight -= 1;
      }
      charge(params.model, usageOf(response.usage, response.usage.output_tokens), budget);
      return response;
    },

    shareUsedToday() {
      return ledger.spentToday(now()) / limits.dailyBudgetUsd;
    },
  };
}
