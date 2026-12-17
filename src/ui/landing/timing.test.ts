import { describe, expect, it } from "vitest";
import { CARD_AFTER, eased, turnShown } from "@/ui/landing/timing";

describe("the count-up easing", () => {
  it("starts at zero and lands exactly on the value", () => {
    expect(eased(779, 0)).toBe(0);
    expect(eased(779, 1)).toBe(779);
  });

  it("is already most of the way there halfway through (ease out)", () => {
    expect(eased(100, 0.5)).toBe(88);
  });

  it("clamps progress outside 0 to 1, so a late frame never overshoots", () => {
    expect(eased(40, 1.7)).toBe(40);
    expect(eased(40, -0.2)).toBe(0);
  });
});

describe("the demo's order", () => {
  it("shows nothing at the start", () => {
    expect([0, 1, 2, 3].map((index) => turnShown(index, 0))).toEqual([false, false, false, false]);
  });

  it("shows the crisis message, then the card, and only then the reply", () => {
    expect(turnShown(CARD_AFTER - 1, CARD_AFTER)).toBe(true); // the crisis message
    expect(turnShown(CARD_AFTER, CARD_AFTER + 1)).toBe(false); // the card's step: the reply waits
    expect(turnShown(CARD_AFTER, CARD_AFTER + 2)).toBe(true);
  });
});
