import { describe, expect, it } from "vitest";
import { normalise } from "@/core/safety/normalise";

describe("normalise (06 §4)", () => {
  describe("width and case", () => {
    it("folds full-width Latin and digits to half-width", () => {
      expect(normalise("ＫＩＬＬ　ＭＹＳＥＬＦ")).toBe("kill myself");
      expect(normalise("１４歳")).toBe("14歳");
    });

    it("folds half-width katakana to full-width before converting it", () => {
      expect(normalise("ﾘｽｶ")).toBe("りすか");
    });

    it("lower-cases Latin text", () => {
      expect(normalise("I Want To Die")).toBe("i want to die");
    });
  });

  describe("katakana to hiragana", () => {
    it("converts katakana so リスカ and りすか match the same pattern", () => {
      expect(normalise("リスカ")).toBe("りすか");
    });

    it("leaves kanji untouched", () => {
      expect(normalise("死にたい")).toBe("死にたい");
    });

    it("converts the slang タヒ (for 死) like any other katakana", () => {
      expect(normalise("タヒにたい")).toBe("たひにたい");
    });
  });

  describe("whitespace", () => {
    it("removes spaces inside Japanese text", () => {
      expect(normalise("死に たい")).toBe("死にたい");
      expect(normalise("死に　たい")).toBe("死にたい");
    });

    it("keeps one space between Latin words", () => {
      expect(normalise("kill   myself")).toBe("kill myself");
      expect(normalise("kill\tmyself")).toBe("kill myself");
    });

    it("removes the space between Latin and Japanese", () => {
      expect(normalise("OD したい")).toBe("odしたい");
    });

    it("removes zero-width characters", () => {
      expect(normalise("死​に‍たい")).toBe("死にたい");
      expect(normalise("ki​ll")).toBe("kill");
    });

    it("trims the ends", () => {
      expect(normalise("  消えたい  ")).toBe("消えたい");
    });
  });

  describe("elongation", () => {
    it("removes long-vowel marks and wave dashes after kana", () => {
      expect(normalise("しにたーい")).toBe("しにたい");
      expect(normalise("しにた〜い")).toBe("しにたい");
      expect(normalise("しにた～い")).toBe("しにたい");
      expect(normalise("消えたいー")).toBe("消えたい");
    });

    it("treats a katakana long-vowel mark the same after conversion", () => {
      expect(normalise("ニュース")).toBe("にゅす");
      expect(normalise("ニュース")).toBe(normalise("にゅーす"));
    });

    it("collapses repeated kana vowels, including small ones", () => {
      expect(normalise("しにたいいい")).toBe("しにたい");
      expect(normalise("しにたぃぃ")).toBe("しにたい");
      expect(normalise("つらああい")).toBe("つらあい");
    });

    it("never collapses Latin letters or consonant kana", () => {
      expect(normalise("kill")).toBe("kill");
      expect(normalise("pills")).toBe("pills");
      expect(normalise("all")).toBe("all");
      expect(normalise("やっった")).toBe("やっった");
    });
  });

  it("is idempotent", () => {
    for (const text of ["しにたーーい", "ＫＩＬＬ  myself", "リスカした〜", "消えたいいい"]) {
      expect(normalise(normalise(text))).toBe(normalise(text));
    }
  });
});
