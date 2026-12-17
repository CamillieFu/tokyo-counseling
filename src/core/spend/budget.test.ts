import { describe, expect, it } from "vitest";
import {
  admissionFor,
  costUsd,
  CRISIS_RESERVE_SHARE,
  dailyBudgetUsd,
  maySpend,
  priceFor,
  CONVERSATION_RESERVE_SHARE,
  NETWORK_RESERVE_SHARE,
  NETWORK_SCREENING_SHARE,
  reserveShareOf,
  SCREENING_RESERVE_SHARE,
  sharedPoolUsd,
  worstCaseCostUsd,
  type ReserveTotals,
} from "@/core/spend/budget";

describe("prices and cost", () => {
  it("prices a known model, and an unknown one as the most expensive (a typo can't look cheap)", () => {
    expect(priceFor("claude-haiku-5-5")).toEqual({ input: 0.1, output: 0.5 });
    expect(priceFor("claude-typo")).toEqual({ input: 2, output: 10 });
  });

  it("charges cache writes at 1.25× and cache reads at 0.1× input", () => {
    const usage = { input: 1_000_000, output: 1_000_000, cacheWrite: 1_000_000, cacheRead: 1_000_000 };
    expect(costUsd(usage, { input: 2, output: 10 })).toBeCloseTo(2 + 2.5 + 0.2 + 10);
  });
});

describe("worstCaseCostUsd", () => {
  it("holds every character as a token written to the cache, plus all the output max_tokens allows", () => {
    // (1,000 characters + 2 messages × 16) × 1.25 × $2 + 1,024 × $10, per million.
    expect(
      worstCaseCostUsd({ characters: 1_000, messages: 2, maxTokens: 1_024 }, { input: 2, output: 10 }),
    ).toBeCloseTo((1_032 * 1.25 * 2 + 1_024 * 10) / 1_000_000);
  });
});

describe("dailyBudgetUsd", () => {
  it("is 1.5 × B / 30 / T, so the worst day is about 5% of the month (06 §8 worked example)", () => {
    expect(dailyBudgetUsd(500, 6)).toBeCloseTo(4.1667, 3);
    expect(dailyBudgetUsd(500, 6) * 6).toBeCloseTo(500 * 0.05);
    expect(dailyBudgetUsd(10, 0)).toBeCloseTo(0.5);
  });
});

describe("admissionFor (06 §8 slowdown table, as shares of the shared pool)", () => {
  it.each([
    [0.5, "new", "allow"],
    [0.69, "new", "allow"],
    [0.7, "new", "throttle"],
    [0.5, "ongoing", "allow"],
    [0.75, "new", "throttle"],
    [0.75, "ongoing", "allow"],
    [0.9, "new", "rest"],
    [0.9, "ongoing", "throttle"],
    [0.95, "new", "rest"],
    [0.95, "ongoing", "throttle"],
    [1, "new", "rest"],
    [1, "ongoing", "rest"],
    [1.5, "crisis", "allow"],
  ] as const)("at %s of the shared pool, %s → %s", (share, priority, admission) => {
    expect(admissionFor(share, priority)).toBe(admission);
  });
});

describe("maySpend: one shared pool, then a 10% reserve for the safety check and crisis replies", () => {
  const budget = 10;
  const shared = sharedPoolUsd(budget); // 9
  const reserve = budget - shared; // 1
  const none: ReserveTotals = { conversation: 0, network: 0, screening: 0, networkScreening: 0 };
  const ask = (
    over: Partial<Parameters<typeof maySpend>[0]> & Pick<Parameters<typeof maySpend>[0], "committed">,
  ) =>
    maySpend({
      budget,
      costUsd: 0.1,
      priority: "new",
      purpose: "reply",
      reserve: none,
      reserveReplyRunning: false,
      ...over,
    });

  it("is the budget less the reserve", () => {
    expect(shared).toBeCloseTo(budget * (1 - CRISIS_RESERVE_SHARE));
  });

  it("lets everyone spend the shared pool, right up to its edge", () => {
    expect(ask({ committed: shared - 0.1 })).toEqual({ allowed: true, fromReserve: 0 });
    expect(ask({ committed: 0, priority: "ongoing" })).toEqual({ allowed: true, fromReserve: 0 });
  });

  it("keeps the reserve from replies that aren't in crisis, even ongoing ones", () => {
    expect(ask({ committed: shared - 0.05, priority: "ongoing" })).toEqual({ allowed: false });
    expect(ask({ committed: shared, priority: "new" })).toEqual({ allowed: false });
  });

  it("lets a crisis reply into the reserve, counting only the part past the pool", () => {
    const verdict = ask({ committed: shared - 0.05, priority: "crisis" });
    expect(verdict.allowed).toBe(true);
    expect(verdict.allowed && verdict.fromReserve).toBeCloseTo(0.05);
  });

  it("caps one crisis conversation's real use of the reserve, and one network's, more loosely", () => {
    const crisis = { committed: shared, priority: "crisis" as const };
    const conversationCap = reserve * CONVERSATION_RESERVE_SHARE;
    const networkCap = reserve * NETWORK_RESERVE_SHARE;
    expect(ask({ ...crisis, reserve: { ...none, conversation: conversationCap - 0.01 } }).allowed).toBe(true);
    expect(ask({ ...crisis, reserve: { ...none, conversation: conversationCap } })).toEqual({
      allowed: false,
    });
    expect(ask({ ...crisis, reserve: { ...none, network: conversationCap } }).allowed).toBe(true);
    expect(ask({ ...crisis, reserve: { ...none, network: networkCap } })).toEqual({ allowed: false });
  });

  it("lets a crisis reply in even when its worst case is larger than the cap", () => {
    const cap = reserve * CONVERSATION_RESERVE_SHARE;
    expect(ask({ committed: shared, priority: "crisis", costUsd: cap * 2 }).allowed).toBe(true);
  });

  it("allows one reserve reply at a time per conversation and network", () => {
    expect(ask({ committed: shared, priority: "crisis", reserveReplyRunning: true })).toEqual({
      allowed: false,
    });
    expect(ask({ committed: 0, priority: "crisis", reserveReplyRunning: true }).allowed).toBe(true);
  });

  it("lets the safety check into its own share of the reserve, whoever is asking, a quarter per network", () => {
    const screening = { committed: shared, purpose: "screening" as const, costUsd: 0.01 };
    expect(ask(screening)).toEqual({ allowed: true, fromReserve: expect.closeTo(0.01, 9) });
    const share = reserve * SCREENING_RESERVE_SHARE;
    expect(ask({ ...screening, reserve: { ...none, screening: share } })).toEqual({ allowed: false });
    expect(
      ask({ ...screening, reserve: { ...none, networkScreening: share * NETWORK_SCREENING_SHARE } }),
    ).toEqual({
      allowed: false,
    });
  });

  it("never passes the daily budget, even for a crisis", () => {
    expect(ask({ committed: budget - 0.05, priority: "crisis" })).toEqual({ allowed: false });
    expect(ask({ committed: budget - 0.05, purpose: "screening" })).toEqual({ allowed: false });
  });
});

describe("reserveShareOf", () => {
  it("fills a hold from the bottom: a call that cost less than it held may not reach the reserve", () => {
    // Held 0.3, of which the top 0.1 was past the pool.
    expect(reserveShareOf({ realUsd: 0.25, held: 0.3, fromReserve: 0.1 })).toBeCloseTo(0.05);
    expect(reserveShareOf({ realUsd: 0.1, held: 0.3, fromReserve: 0.1 })).toBe(0);
    expect(reserveShareOf({ realUsd: 0.3, held: 0.3, fromReserve: 0 })).toBe(0);
  });
});
