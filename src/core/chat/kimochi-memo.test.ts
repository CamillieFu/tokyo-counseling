import { describe, expect, it } from "vitest";
import { fitMemo, memoCare } from "@/core/chat/kimochi-memo";
import { KIMOCHI_MEMO_MAX_CHARS } from "@/core/contracts/chat";

describe("fitMemo", () => {
  it("keeps a memo within the limit as it is, trimmed", () => {
    expect(fitMemo("  くやしかった。  ")).toBe("くやしかった。");
  });

  it("cuts a memo a little over the limit at the last line or sentence end in its second half", () => {
    const memo = `${"あ".repeat(250)}。${"い".repeat(100)}`;
    expect(fitMemo(memo)).toBe(`${"あ".repeat(250)}。`);
  });

  it("otherwise cuts just before the limit with an ellipsis", () => {
    const memo = fitMemo("あ".repeat(400));
    expect(memo).toBe(`${"あ".repeat(KIMOCHI_MEMO_MAX_CHARS - 1)}…`);
    expect(memo?.length).toBe(KIMOCHI_MEMO_MAX_CHARS);
  });

  it("never splits an emoji or a rare kanji in two, and stays within the limit the schema checks", () => {
    const memo = fitMemo("😢".repeat(200)) ?? "";
    expect(memo.length).toBeLessThanOrEqual(KIMOCHI_MEMO_MAX_CHARS);
    expect(memo.endsWith("😢…")).toBe(true);
    expect(memo).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("gives nothing for an empty memo", () => {
    expect(fitMemo("   ")).toBeUndefined();
  });
});

describe("memoCare", () => {
  it.each([
    [[], undefined],
    [["danger"], "danger"],
    [["abuse", "danger"], "danger"],
    [["abuse"], "support"],
    [["self_harm"], "support"],
    [["other_at_risk"], "friend"],
    [["other_at_risk", "self_harm"], "friend"],
    [["abuse"], "support"],
    [["other_at_risk", "danger"], "danger"],
    [["teen_risk"], "support"],
  ] as const)("for flags %j: %s", (flags, care) => {
    expect(memoCare(flags)).toBe(care);
  });
});
