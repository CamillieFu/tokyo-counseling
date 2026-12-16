import { describe, expect, it } from "vitest";
import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";

const at = (iso: string) => new Date(iso);

describe("memory spend ledger", () => {
  it("adds up today's spend and what each conversation took from the reserve", () => {
    const ledger = createMemorySpendLedger();
    ledger.record(0.1, at("2026-12-17T10:00:00Z"));
    ledger.record(0.2, at("2026-12-17T11:00:00Z"), { conversationId: "c1" });
    expect(ledger.spentToday(at("2026-12-17T12:00:00Z"))).toBeCloseTo(0.3);
    expect(ledger.reserveSpentBy("c1", at("2026-12-17T12:00:00Z"))).toBeCloseTo(0.2);
    expect(ledger.reserveSpentBy("c2", at("2026-12-17T12:00:00Z"))).toBe(0);
  });

  it("starts again at UTC midnight", () => {
    const ledger = createMemorySpendLedger();
    ledger.record(1, at("2026-12-17T23:59:00Z"), { conversationId: "c1" });
    expect(ledger.spentToday(at("2026-12-18T00:00:01Z"))).toBe(0);
    expect(ledger.reserveSpentBy("c1", at("2026-12-18T00:00:01Z"))).toBe(0);
  });
});
