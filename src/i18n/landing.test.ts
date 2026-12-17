import { describe, expect, it } from "vitest";
import { LANDING } from "@/i18n/landing";
import { CARD_AFTER } from "@/ui/landing/timing";

// Both languages tell the same story, in the same shape (FR2).

const { ja, en } = LANDING;

describe("the landing page in both languages", () => {
  it("has the same number of items in every list", () => {
    const shape = (text: typeof ja) => [
      text.demo.turns.length,
      text.demo.cardContacts.length,
      text.vision.points.length,
      text.safety.steps.length,
      text.safety.extras.length,
      text.built.layers.length,
      text.built.stats.length,
      text.founder.paragraphs.length,
    ];
    expect(shape(en)).toEqual(shape(ja));
  });

  it("shows the same numbers", () => {
    expect(en.built.stats.map((stat) => stat.value)).toEqual(ja.built.stats.map((stat) => stat.value));
  });

  it("has the demo's crisis message from the person, right before the card, and a reply after it", () => {
    for (const text of [ja, en]) {
      expect(text.demo.turns[CARD_AFTER - 1]?.who).toBe("you");
      expect(text.demo.turns[CARD_AFTER]?.who).toBe("hidamari");
    }
  });

  it("starts the demo's card with the emergency numbers", () => {
    for (const text of [ja, en]) {
      expect(text.demo.cardContacts[0]).toContain("119");
      expect(text.demo.cardContacts[1]).toContain("110");
    }
  });
});
