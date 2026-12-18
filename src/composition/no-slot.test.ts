import { describe, expect, it } from "vitest";
import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";
import { pausedWhenNoSlot } from "@/composition/no-slot";

const ledgerWith = (capacity: number) => ({ ...createMemorySpendLedger(), capacity: () => capacity });
const switchIs = (on: boolean) => ({ killSwitchOn: () => on });

describe("the contacts-only page", () => {
  it("shows when the kill switch is on, or when there's no spend slot", () => {
    expect(pausedWhenNoSlot(switchIs(true), ledgerWith(1)).killSwitchOn()).toBe(true);
    expect(pausedWhenNoSlot(switchIs(false), ledgerWith(0)).killSwitchOn()).toBe(true);
  });

  it("not on a tenth of D (the database is down): replies continue, within it", () => {
    expect(pausedWhenNoSlot(switchIs(false), ledgerWith(0.1)).killSwitchOn()).toBe(false);
  });
});
