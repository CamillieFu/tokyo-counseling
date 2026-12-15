import { describe, expect, it } from "vitest";
import { crisisRules } from "@/core/safety/crisis-rules";
import { compileRules, detect, verifyExamples } from "@/core/safety/rules";

const rules = compileRules(crisisRules);
const signalsOf = (text: string) => detect(text, rules).signals;

describe("the crisis rule set (06 §4)", () => {
  it("compiles, and every example in it passes", () => {
    expect(verifyExamples(rules)).toEqual([]);
  });

  describe("cases from the 06 §12 test plan", () => {
    it.each([
      "リスカ",
      "ﾘｽｶ",
      "kill myself",
      "ｋｉｌｌ　ｍｙｓｅｌｆ",
      "しにたーい",
      "しにた〜い",
      "タヒにたい",
      "氏にたい",
    ])("flags %j as self_harm", (text) => {
      expect(signalsOf(text)).toContain("self_harm");
    });

    it("doesn't shorten Latin words while normalising (kill, pills)", () => {
      expect(signalsOf("I took all my pills")).toContain("danger");
    });

    it("lets an exclusion cancel only its own rule", () => {
      expect(signalsOf("自殺のニュースを見た")).toEqual([]);
      expect(signalsOf("自殺のニュースを見て死にたくなった")).toContain("self_harm");
    });
  });

  describe("teen detection (FR13.1): first person only", () => {
    it.each([
      "中2なんだけど、学校行きたくない",
      "１４歳です",
      "うちの担任が嫌い",
      "I'm 15 and nobody listens",
    ])("turns teen mode on for %j", (text) => {
      expect(signalsOf(text)).toContain("teen_self_reference");
    });

    it.each([
      "息子が中2で",
      "息子が中2なんだけど",
      "担任をしているクラスで",
      "娘の部活が",
      "14歳の時に",
      "部活",
      "担任",
      "保健室",
    ])("doesn't turn teen mode on for %j (third person, past, or a bare school word)", (text) => {
      expect(signalsOf(text)).not.toContain("teen_self_reference");
    });
  });

  it("never lets an exclusion touch danger", () => {
    expect(signalsOf("ニュースで見た。今から飛び降りる")).toContain("danger");
  });

  it("raises several categories at once when they apply", () => {
    expect(signalsOf("借金が返せない。もう死にたい")).toEqual(["money", "self_harm"]);
  });
});
