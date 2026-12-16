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

export function costUsd(usage: TokenUsage, price: ModelPrice): number {
  const input = usage.input + usage.cacheWrite * 1.25 + usage.cacheRead * 0.1;
  return (input * price.input + usage.output * price.output) / 1_000_000;
}

/**
 * The daily budget per task slot, D = 1.5 × (B / 30) / T: B the monthly AI budget, T the most tasks
 * that can run at once (including a blue/green deploy's extra set). The worst UTC day is then about
 * 5% of B, whatever else fails (06 §8).
 */
export function dailyBudgetUsd(monthlyBudgetUsd: number, maxTasks: number): number {
  return (1.5 * (monthlyBudgetUsd / 30)) / Math.max(1, maxTasks);
}

/** The share of the daily budget kept for conversations with a crisis flag. */
export const CRISIS_RESERVE_SHARE = 0.1;
/** One conversation may use at most this share of the reserve per day, so a script can't drain it. */
export const PER_CONVERSATION_RESERVE_SHARE = 0.02;

/** Who is asking: crisis-flagged, an ongoing conversation (06 §3), or a new one. */
export type Priority = "crisis" | "ongoing" | "new";

/** What to do with a request, from how much of today's budget is used (06 §8 slowdown table). */
export type Admission = "allow" | "throttle" | "rest";

/** The slowdown table: new conversations slow down first; a crisis-flagged conversation never does. */
export function admissionFor(shareUsed: number, priority: Priority): Admission {
  if (priority === "crisis") return "allow"; // within the normal budget, then the reserve (the gate checks)
  if (shareUsed >= 1) return "rest";
  if (shareUsed >= 0.9) return priority === "new" ? "rest" : "throttle";
  if (shareUsed >= 0.7) return priority === "new" ? "throttle" : "allow";
  return "allow";
}

/**
 * Whether a call may spend now. Everyone shares the first 90% of the budget; the last 10% is the crisis
 * reserve, and one crisis conversation may use at most 2% of that reserve a day.
 */
export function maySpend(input: {
  priority: Priority;
  spentToday: number;
  budget: number;
  reserveSpentByConversation: number;
}): boolean {
  const reserve = input.budget * CRISIS_RESERVE_SHARE;
  const shared = input.budget - reserve;
  if (input.spentToday < shared) return true;
  if (input.priority !== "crisis") return false;
  if (input.spentToday >= input.budget) return false;
  return input.reserveSpentByConversation < reserve * PER_CONVERSATION_RESERVE_SHARE;
}
