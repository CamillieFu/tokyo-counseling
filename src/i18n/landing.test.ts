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
      text.safety.lanes.length,
      text.checkIn.points.length,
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

  it("keeps 119 and 110 on the demo's card, in small print after the listening lines", () => {
    for (const text of [ja, en]) {
      expect(text.demo.cardEmergency).toMatch(/119.*110/);
      expect(text.demo.cardContacts.join()).not.toMatch(/119|110/);
    }
  });

  it("keeps the check-in notification free of what was talked about (FR12.5)", () => {
    // Japanese by two-character pieces, English by words: the notice shares none with the step itself.
    const pieces = (value: string, ja: boolean) =>
      ja
        ? new Set([...value].slice(0, -1).map((char, index) => char + [...value][index + 1]))
        : new Set(value.toLowerCase().match(/[a-z]{4,}/g) ?? []);
    for (const [text, ja] of [
      [LANDING.ja, true],
      [LANDING.en, false],
    ] as const) {
      const notice = pieces(text.checkIn.later.notice, ja);
      const content = pieces(text.checkIn.today.saved, ja);
      expect([...notice].filter((piece) => content.has(piece))).toEqual([]);
    }
  });

  it("has the reply say feelings can shift, and highlights exactly that part", () => {
    for (const text of [ja, en]) {
      const reply = text.demo.turns[CARD_AFTER];
      expect(reply?.shift).toBeTruthy();
      expect(reply?.text).toContain(reply?.shift);
    }
  });
});
