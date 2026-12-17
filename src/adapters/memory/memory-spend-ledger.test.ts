import { describe, expect, it } from "vitest";
import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";

const NOW = new Date("2026-12-17T12:00:00Z");
const who = { conversationId: "c1", networkKey: "n1" };

describe("memory spend ledger", () => {
  it("adds up the day's spend, and the reserve's use by conversation, network and screening", () => {
    const ledger = createMemorySpendLedger();
    ledger.record(1, NOW);
    ledger.record(0.5, NOW, { usd: 0.2, conversationId: "c1", networkKey: "n1", purpose: "reply" });
    ledger.record(0.1, NOW, { usd: 0.1, conversationId: "c2", networkKey: "n1", purpose: "reply" });
    ledger.record(0.01, NOW, { usd: 0.01, conversationId: "c1", networkKey: "n1", purpose: "screening" });
    expect(ledger.spentToday(NOW)).toBeCloseTo(1.61);
    const totals = ledger.reserveToday(NOW, who);
    expect(totals.conversation).toBeCloseTo(0.2);
    expect(totals.network).toBeCloseTo(0.3);
    expect(totals.screening).toBeCloseTo(0.01);
    expect(totals.networkScreening).toBeCloseTo(0.01);
    expect(ledger.reserveToday(NOW, { conversationId: "c9", networkKey: "n2" }).networkScreening).toBe(0);
  });

  it("counts no network for a caller whose network is unknown, and ignores empty reserve use", () => {
    const ledger = createMemorySpendLedger();
    ledger.record(0.5, NOW, { usd: 0.2, conversationId: "c1", networkKey: null, purpose: "reply" });
    ledger.record(0.5, NOW, { usd: 0, conversationId: "c3", networkKey: "n1", purpose: "reply" });
    ledger.record(0.1, NOW, { usd: 0.1, conversationId: "c1", networkKey: null, purpose: "screening" });
    expect(ledger.reserveToday(NOW, { conversationId: "c1", networkKey: null })).toEqual({
      conversation: 0.2,
      network: 0,
      screening: 0.1,
      networkScreening: 0,
    });
    expect(ledger.reserveToday(NOW, { conversationId: "c3", networkKey: "n1" }).conversation).toBe(0);
  });

  it("starts again at UTC midnight", () => {
    const ledger = createMemorySpendLedger();
    ledger.record(1, NOW, { usd: 0.2, conversationId: "c1", networkKey: "n1", purpose: "screening" });
    const tomorrow = new Date("2026-12-18T00:00:01Z");
    expect(ledger.spentToday(tomorrow)).toBe(0);
    expect(ledger.reserveToday(tomorrow, who)).toEqual({
      conversation: 0,
      network: 0,
      screening: 0,
      networkScreening: 0,
    });
  });
});
