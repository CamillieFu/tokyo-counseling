import { describe, expect, it } from "vitest";
import {
  admissionFor,
  costUsd,
  CRISIS_RESERVE_SHARE,
  dailyBudgetUsd,
  maySpend,
  PER_CONVERSATION_RESERVE_SHARE,
  priceFor,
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

describe("dailyBudgetUsd", () => {
  it("is 1.5 × B / 30 / T, so the worst day is about 5% of the month (06 §8 worked example)", () => {
    expect(dailyBudgetUsd(500, 6)).toBeCloseTo(4.1667, 3);
    expect(dailyBudgetUsd(500, 6) * 6).toBeCloseTo(500 * 0.05);
    expect(dailyBudgetUsd(10, 0)).toBeCloseTo(0.5);
  });
});

describe("admissionFor (06 §8 slowdown table)", () => {
  it.each([
    [0.5, "new", "allow"],
    [0.5, "ongoing", "allow"],
    [0.75, "new", "throttle"],
    [0.75, "ongoing", "allow"],
    [0.95, "new", "rest"],
    [0.95, "ongoing", "throttle"],
    [1, "new", "rest"],
    [1, "ongoing", "rest"],
    [1.5, "crisis", "allow"],
  ] as const)("at %s of the budget, %s → %s", (share, priority, admission) => {
    expect(admissionFor(share, priority)).toBe(admission);
  });
});

describe("maySpend: a 10% crisis reserve, at most 2% of it per conversation", () => {
  const budget = 10;
  const reserve = budget * CRISIS_RESERVE_SHARE;
  const atReserve = budget - reserve;

  it("lets everyone spend the shared 90%", () => {
    expect(
      maySpend({ priority: "new", spentToday: atReserve - 0.01, budget, reserveSpentByConversation: 0 }),
    ).toBe(true);
  });

  it("keeps the last 10% for crisis conversations", () => {
    expect(
      maySpend({ priority: "ongoing", spentToday: atReserve, budget, reserveSpentByConversation: 0 }),
    ).toBe(false);
    expect(
      maySpend({ priority: "crisis", spentToday: atReserve, budget, reserveSpentByConversation: 0 }),
    ).toBe(true);
  });

  it("caps one crisis conversation's share of the reserve, so a script can't drain it", () => {
    const cap = reserve * PER_CONVERSATION_RESERVE_SHARE;
    expect(
      maySpend({ priority: "crisis", spentToday: atReserve, budget, reserveSpentByConversation: cap }),
    ).toBe(false);
  });

  it("stops everything at the full budget", () => {
    expect(maySpend({ priority: "crisis", spentToday: budget, budget, reserveSpentByConversation: 0 })).toBe(
      false,
    );
  });
});
