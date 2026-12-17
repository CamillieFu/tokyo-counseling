// The spending ceiling's arithmetic (03 §11, 06 §8): pure, so every rule is tested without a clock,
// a network or a database. The gate (adapters) and the use case (application) apply it.

/** USD per million tokens. Cache writes cost 1.25× input, cache reads 0.1× input (⚠ re-check at setup). */
export interface ModelPrice {
  input: number;
  output: number;
}

/** From the Claude API reference, cached 2026-10-06 (06 §8); overridable by config. */
export const DEFAULT_PRICES: Readonly<Record<string, ModelPrice>> = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

/** An unknown model is priced as the most expensive known one, so a typo can never make calls look cheap. */
export function priceFor(
  model: string,
  prices: Readonly<Record<string, ModelPrice>> = DEFAULT_PRICES,
): ModelPrice {
  const known = prices[model];
  if (known) return known;
  const all = Object.values(prices);
  return {
    input: Math.max(...all.map((p) => p.input)),
    output: Math.max(...all.map((p) => p.output)),
  };
}

export interface TokenUsage {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

const CACHE_WRITE_FACTOR = 1.25;

export function costUsd(usage: TokenUsage, price: ModelPrice): number {
  const input = usage.input + usage.cacheWrite * CACHE_WRITE_FACTOR + usage.cacheRead * 0.1;
  return (input * price.input + usage.output * price.output) / 1_000_000;
}

/** A few tokens of framing per message (role markers and the like). */
const TOKENS_PER_MESSAGE = 16;

/**
 * What a call can cost at most, held before it starts so calls still running count against the budget.
 * Input is estimated at one token per character, all written to the cache, plus every output token
 * `maxTokens` allows. Approximate: ordinary Japanese and English use fewer tokens, but rare kanji or
 * emoji can use more, so the ceiling holds to within that margin.
 */
export function worstCaseCostUsd(
  input: { characters: number; messages: number; maxTokens: number },
  price: ModelPrice,
): number {
  const inputTokens = input.characters + input.messages * TOKENS_PER_MESSAGE;
  return (inputTokens * CACHE_WRITE_FACTOR * price.input + input.maxTokens * price.output) / 1_000_000;
}

/**
 * The daily budget per task slot, D = 1.5 × (B / 30) / T: B the monthly AI budget, T the most tasks
 * that can run at once (including a blue/green deploy's extra set). The worst UTC day is then about
 * 5% of B, whatever else fails (06 §8).
 */
export function dailyBudgetUsd(monthlyBudgetUsd: number, maxTasks: number): number {
  return (1.5 * (monthlyBudgetUsd / 30)) / Math.max(1, maxTasks);
}

/** The share of the daily budget kept for crisis conversations and the safety check. */
export const CRISIS_RESERVE_SHARE = 0.1;
/** The share of the reserve the safety classifier may use, so it can always run, even while resting. */
export const SCREENING_RESERVE_SHARE = 0.2;
/** The share of the screening share one network may use, so one network can't use it up for everyone. */
export const NETWORK_SCREENING_SHARE = 0.25;
/** The share of the reserve one crisis conversation may use in a day: several replies. */
export const CONVERSATION_RESERVE_SHARE = 0.3;
/**
 * The share of the reserve one network may use in a day: room for several people on a shared network
 * (a school, a shelter), while a script that drops its token to start over still shares this cap.
 */
export const NETWORK_RESERVE_SHARE = 0.5;

/** What everyone shares; the rest of the daily budget is the crisis reserve. */
export function sharedPoolUsd(budget: number): number {
  return budget * (1 - CRISIS_RESERVE_SHARE);
}

/** Who is asking: crisis-flagged, an ongoing conversation (06 §3), or a new one. */
export type Priority = "crisis" | "ongoing" | "new";

/** What a call is for: the safety classifier's check, or the reply itself. */
export type Purpose = "screening" | "reply";

/** What to do with a request, from how much of the shared pool is used (06 §8 slowdown table). */
export type Admission = "allow" | "throttle" | "rest";

/**
 * The slowdown table, as shares of the shared pool: new conversations slow down at 70% and rest at
 * 90%; ongoing ones slow down at 90% and rest at 100%; a crisis conversation never does (it goes on
 * into the reserve, which the gate checks).
 */
export function admissionFor(shareUsed: number, priority: Priority): Admission {
  if (priority === "crisis") return "allow";
  if (shareUsed >= 1) return "rest";
  if (shareUsed >= 0.9) return priority === "new" ? "rest" : "throttle";
  if (shareUsed >= 0.7) return priority === "new" ? "throttle" : "allow";
  return "allow";
}

/** What the reserve has given today: real, settled costs. */
export interface ReserveTotals {
  conversation: number;
  network: number;
  screening: number;
  /** The safety checks this network has had from the reserve. */
  networkScreening: number;
}

export type SpendVerdict = { allowed: true; fromReserve: number } | { allowed: false };

/**
 * Whether a call may start. Everyone shares the pool; past it, only safety checks and crisis replies
 * may use the reserve, each within its caps, and nothing passes the daily budget. `committed` counts
 * what running calls hold, so the day stays within budget; the caps use real costs, one reply at a
 * time per conversation, so a large worst case never blocks a crisis reply and overshoot is one reply.
 */
export function maySpend(input: {
  budget: number;
  committed: number;
  costUsd: number;
  priority: Priority;
  purpose: Purpose;
  reserve: ReserveTotals;
  /** A reserve reply is already running for this conversation. */
  reserveReplyRunning: boolean;
}): SpendVerdict {
  const after = input.committed + input.costUsd;
  if (after > input.budget) return { allowed: false };
  const shared = sharedPoolUsd(input.budget);
  const fromReserve = Math.max(0, after - Math.max(input.committed, shared));
  if (fromReserve === 0) return { allowed: true, fromReserve };

  const reserve = input.budget - shared;
  if (input.purpose === "screening") {
    const share = reserve * SCREENING_RESERVE_SHARE;
    return input.reserve.screening < share && input.reserve.networkScreening < share * NETWORK_SCREENING_SHARE
      ? { allowed: true, fromReserve }
      : { allowed: false };
  }
  if (input.priority !== "crisis" || input.reserveReplyRunning) return { allowed: false };
  return input.reserve.conversation < reserve * CONVERSATION_RESERVE_SHARE &&
    input.reserve.network < reserve * NETWORK_RESERVE_SHARE
    ? { allowed: true, fromReserve }
    : { allowed: false };
}

/**
 * The part of a finished call's real cost that came from the reserve. A call held `held` with
 * `fromReserve` above the shared line; its real cost fills the hold from the bottom, so a call that
 * cost less than it held may not have reached the reserve at all.
 */
export function reserveShareOf(input: { realUsd: number; held: number; fromReserve: number }): number {
  return Math.max(0, input.realUsd - (input.held - input.fromReserve));
}
