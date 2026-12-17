import { describe, expect, it } from "vitest";
import { CRISIS_RESERVE_SHARE } from "@/core/spend/budget";
import { LANDING } from "@/i18n/landing";
import { CASES } from "./safety-review/cases";

// The landing page's numbers, checked against the code, so the page can't drift into claims that are no
// longer true.

const stats = (index: number) => LANDING.en.built.stats[index];

describe("the landing page's numbers", () => {
  it("says the same numbers in both languages", () => {
    expect(LANDING.ja.built.stats.map((stat) => stat.value)).toEqual(
      LANDING.en.built.stats.map((stat) => stat.value),
    );
  });

  it("keeps the crisis reserve at the budget's real share", () => {
    expect(stats(1)).toMatchObject({ value: CRISIS_RESERVE_SHARE * 100, suffix: "%" });
  });

  it("counts the safety review's conversations", () => {
    expect(stats(3)?.value).toBe(CASES.length);
  });
});
