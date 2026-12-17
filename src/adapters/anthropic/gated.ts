import type { Message, RawMessageStreamEvent } from "@anthropic-ai/sdk/resources/messages/messages";
import type { AnthropicCalls, RequestOptions } from "@/adapters/anthropic/client";
import {
  CRISIS_RESERVE_SHARE,
  costUsd,
  maySpend,
  priceFor,
  reserveShareOf,
  sharedPoolUsd,
  worstCaseCostUsd,
  type ModelPrice,
  type Purpose,
  type TokenUsage,
} from "@/core/spend/budget";
import type { CallBudget } from "@/ports/chat-model";
import type { SpendLedger } from "@/ports/spend-ledger";
import type { SpendStatus } from "@/ports/spend-status";

// GatedAnthropic (06 §8): every call passes the daily budget, attempts per minute and calls at once
// (each with a crisis reserve). A call holds its worst-case cost while it runs and is charged its real
// cost when it ends, so a day's spend stays within the budget however many calls are in flight.

export type GatedOptions = RequestOptions & { budget: CallBudget; purpose: Purpose };

type StreamParams = Parameters<AnthropicCalls["stream"]>[0];
type CreateParams = Parameters<AnthropicCalls["create"]>[0];

export interface GatedCalls {
  stream(params: StreamParams, options: GatedOptions): ReturnType<AnthropicCalls["stream"]>;
  create(params: CreateParams, options: GatedOptions): ReturnType<AnthropicCalls["create"]>;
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

type UsageFields = {
  input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
};

/**
 * Usage from a whole response, or from a stream: its start, then its latest delta, whose counts are
 * cumulative and win when present.
 */
export function usageOf(
  start: UsageFields | undefined,
  outputTokens: number,
  delta?: UsageFields,
): TokenUsage {
  return {
    input: delta?.input_tokens ?? start?.input_tokens ?? 0,
    cacheWrite: delta?.cache_creation_input_tokens ?? start?.cache_creation_input_tokens ?? 0,
    cacheRead: delta?.cache_read_input_tokens ?? start?.cache_read_input_tokens ?? 0,
    output: outputTokens,
  };
}

type TextLike = string | readonly { type: string; text?: string }[] | undefined;

const characters = (content: TextLike): number =>
  typeof content === "string"
    ? content.length
    : (content ?? []).reduce((sum, block) => sum + (block.text?.length ?? 0), 0);

/** The size of a request's text: the system prompt and every message. */
export function requestSize(params: { system?: TextLike; messages: readonly { content: TextLike }[] }): {
  characters: number;
  messages: number;
} {
  return {
    characters:
      characters(params.system) + params.messages.reduce((sum, m) => sum + characters(m.content), 0),
    messages: params.messages.length + 1,
  };
}

interface Hold {
  usd: number;
  fromReserve: number;
  model: string;
  budget: CallBudget;
  purpose: Purpose;
}

export function createGatedAnthropic(
  calls: AnthropicCalls,
  limits: GateLimits,
  ledger: SpendLedger,
  now: () => Date = () => new Date(),
): GatedCalls & SpendStatus {
  const attempts: number[] = []; // start times of attempts in the last minute
  const holds = new Set<Hold>(); // calls still running, each holding its worst-case cost

  const committed = (time: Date) =>
    ledger.spentToday(time) + [...holds].reduce((sum, hold) => sum + hold.usd, 0);

  /** Whether a reply drawing on the reserve is running for this conversation or network. */
  const reserveReplyRunning = (budget: CallBudget) =>
    [...holds].some(
      (hold) =>
        hold.purpose === "reply" &&
        hold.fromReserve > 0 &&
        (hold.budget.conversationId === budget.conversationId ||
          (budget.networkKey !== null && hold.budget.networkKey === budget.networkKey)),
    );

  /** Every HTTP attempt counts, including the SDK's retries, so a call reserves 1 + maxRetries. */
  const admit = (
    params: StreamParams | CreateParams,
    { budget, purpose, maxRetries = 0 }: GatedOptions,
  ): Hold => {
    const time = now();
    const crisis = budget.priority === "crisis";
    const allowed = (limit: number) => (crisis ? limit : limit * (1 - CRISIS_RESERVE_SHARE));
    const usd = worstCaseCostUsd(
      { ...requestSize(params), maxTokens: params.max_tokens },
      priceFor(params.model, limits.prices),
    );
    const verdict = maySpend({
      budget: limits.dailyBudgetUsd,
      committed: committed(time),
      costUsd: usd,
      priority: budget.priority,
      purpose,
      reserve: ledger.reserveToday(time, budget),
      reserveReplyRunning: reserveReplyRunning(budget),
    });
    if (!verdict.allowed) throw new GateClosedError("budget");
    while (attempts.length > 0 && (attempts[0] ?? 0) <= time.getTime() - MINUTE_MS) attempts.shift();
    const needed = 1 + maxRetries;
    if (attempts.length + needed > allowed(limits.attemptsPerMinute)) throw new GateClosedError("rate");
    if (holds.size + 1 > allowed(limits.maxConcurrent)) throw new GateClosedError("concurrency");
    for (let i = 0; i < needed; i += 1) attempts.push(time.getTime());
    const hold: Hold = { usd, fromReserve: verdict.fromReserve, model: params.model, budget, purpose };
    holds.add(hold);
    return hold;
  };

  /** Releases a hold and charges the real cost, once; the reserve is charged only what reached it. */
  const settle = (hold: Hold, usage: TokenUsage) => {
    if (!holds.delete(hold)) return;
    const usd = costUsd(usage, priceFor(hold.model, limits.prices));
    const fromReserve = reserveShareOf({ realUsd: usd, held: hold.usd, fromReserve: hold.fromReserve });
    ledger.record(
      usd,
      now(),
      fromReserve > 0
        ? {
            usd: fromReserve,
            conversationId: hold.budget.conversationId,
            networkKey: hold.budget.networkKey,
            purpose: hold.purpose,
          }
        : undefined,
    );
  };

  return {
    async stream(params, options) {
      const hold = admit(params, options);
      const { budget: _budget, purpose: _purpose, ...requestOptions } = options;
      let events: AsyncIterable<RawMessageStreamEvent>;
      try {
        events = await calls.stream(params, requestOptions);
      } catch (error) {
        settle(hold, usageOf(undefined, 0));
        throw error;
      }
      let start: UsageFields | undefined;
      let delta: UsageFields | undefined;
      let output = 0;
      const finish = () => settle(hold, usageOf(start, output, delta));
      const gated = (async function* () {
        try {
          for await (const event of events) {
            if (event.type === "message_start") start = event.message.usage;
            if (event.type === "message_delta") {
              delta = event.usage;
              output = event.usage.output_tokens;
            }
            yield event;
          }
        } finally {
          // Charged however the stream ends (finished, failed, or abandoned): tokens used are tokens paid.
          finish();
        }
      })();
      // A generator closed before its first step never runs its `finally`: settle here too, so the
      // hold and its slot are released even if nobody reads the stream.
      const close = gated.return.bind(gated);
      gated.return = (value) => {
        finish();
        return close(value);
      };
      return gated;
    },

    async create(params, options) {
      const hold = admit(params, options);
      const { budget: _budget, purpose: _purpose, ...requestOptions } = options;
      let response: Message;
      try {
        response = await calls.create(params, requestOptions);
      } catch (error) {
        settle(hold, usageOf(undefined, 0));
        throw error;
      }
      settle(hold, usageOf(response.usage, response.usage.output_tokens));
      return response;
    },

    shareUsedToday() {
      return committed(now()) / sharedPoolUsd(limits.dailyBudgetUsd);
    },
  };
}
