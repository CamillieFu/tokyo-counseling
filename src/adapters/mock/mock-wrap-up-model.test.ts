import { describe, expect, it } from "vitest";
import { createMockWrapUpModel } from "@/adapters/mock/mock-wrap-up-model";
import { KIMOCHI_MEMO_MAX_CHARS } from "@/core/contracts/chat";
import type { KimochiMemoInput } from "@/ports/wrap-up-model";

const input = (said: string[], extra: Partial<KimochiMemoInput> = {}): KimochiMemoInput => ({
  messages: said.flatMap((content) => [
    { role: "user" as const, content },
    { role: "assistant" as const, content: "そうなんだ。" },
  ]),
  language: "ja",
  signal: new AbortController().signal,
  budget: { priority: "ongoing", conversationId: "c1", networkKey: null },
  ...extra,
});

describe("mock wrap-up model", () => {
  it("builds the memo from the person's last few messages, never from Hidamari's", async () => {
    const result = await createMockWrapUpModel().kimochiMemo(input(["一", "二", "三", "四"]));
    expect(result).toEqual({ kind: "ok", kimochiMemo: "今日のきもちメモ\n・二\n・三\n・四" });
  });

  it("writes in English when asked, within the length limit", async () => {
    const result = await createMockWrapUpModel().kimochiMemo(input(["x".repeat(400)], { language: "en" }));
    expect(result.kind === "ok" && result.kimochiMemo.startsWith("My feelings note")).toBe(true);
    expect(result.kind === "ok" && result.kimochiMemo.length).toBe(KIMOCHI_MEMO_MAX_CHARS);
  });

  it("stays within the limit the client checks, even with emoji", async () => {
    const result = await createMockWrapUpModel().kimochiMemo(input(["😢".repeat(400)]));
    expect(result.kind === "ok" && result.kimochiMemo.length).toBeLessThanOrEqual(KIMOCHI_MEMO_MAX_CHARS);
  });

  it.each([
    ["[mock:refusal]", "refused"],
    ["[mock:error]", "failed"],
  ])("follows the %s trigger", async (trigger, kind) => {
    await expect(createMockWrapUpModel().kimochiMemo(input([`x ${trigger}`]))).resolves.toEqual({ kind });
  });

  it("does nothing once the person has left", async () => {
    await expect(
      createMockWrapUpModel().kimochiMemo(input(["x"], { signal: AbortSignal.abort() })),
    ).resolves.toEqual({ kind: "failed" });
  });
});
