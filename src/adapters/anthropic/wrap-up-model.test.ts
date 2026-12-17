import { APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import type { Message } from "@anthropic-ai/sdk/resources/messages/messages";
import { describe, expect, it, vi } from "vitest";
import type { AnthropicCalls } from "@/adapters/anthropic/client";
import { GateClosedError } from "@/adapters/anthropic/gated";
import {
  createAnthropicWrapUpModel,
  fitMemo,
  WRAP_UP_MAX_TOKENS,
  WRAP_UP_TIMEOUT_MS,
} from "@/adapters/anthropic/wrap-up-model";
import { KIMOCHI_MEMO_MAX_CHARS } from "@/core/contracts/chat";
import type { Metrics } from "@/ports/metrics";
import type { KimochiMemoInput } from "@/ports/wrap-up-model";

const BUDGET = { priority: "ongoing" as const, conversationId: "c1", networkKey: "n1" };
const answer = (
  text: string,
  stop_reason: Message["stop_reason"] = "end_turn",
  category: string | null = null,
) =>
  ({
    content: [{ type: "text", text, citations: null }],
    stop_reason,
    stop_details: category === null ? null : { type: "refusal", category, explanation: null },
  }) as unknown as Message;
const memoJson = (memo: string) => JSON.stringify({ kimochi_memo: memo });

function modelWith(...replies: (Message | Error)[]) {
  const metrics = { count: vi.fn<Metrics["count"]>() };
  const create = vi.fn<AnthropicCalls["create"]>();
  for (const reply of replies) {
    if (reply instanceof Error) create.mockRejectedValueOnce(reply);
    else create.mockResolvedValueOnce(reply);
  }
  const calls: AnthropicCalls = { stream: vi.fn(), create };
  return {
    metrics,
    create,
    model: createAnthropicWrapUpModel({ calls, model: "claude-sonnet-5-5", metrics }),
  };
}

const input = (extra: Partial<KimochiMemoInput> = {}): KimochiMemoInput => ({
  messages: [
    { role: "user", content: "中2なんだけど、くやしくて" },
    { role: "assistant", content: "そうなんだ。" },
  ],
  language: "ja",
  signal: new AbortController().signal,
  budget: BUDGET,
  ...extra,
});

describe("Anthropic wrap-up model", () => {
  it("asks for the memo as structured output, from the conversation as data, through the gate", async () => {
    const { model, create } = modelWith(answer(memoJson("くやしかった。")));
    await expect(model.kimochiMemo(input({ language: "en" }))).resolves.toEqual({
      kind: "ok",
      kimochiMemo: "くやしかった。",
    });
    const [params, options] = create.mock.calls[0] ?? [];
    expect(params?.max_tokens).toBe(WRAP_UP_MAX_TOKENS);
    expect(params?.output_config?.format).toMatchObject({ type: "json_schema" });
    expect(JSON.stringify(params?.system)).toContain("English");
    expect(params?.messages[0]?.content).toContain("<conversation>");
    expect(options).toMatchObject({
      maxRetries: 1,
      timeout: WRAP_UP_TIMEOUT_MS,
      budget: BUDGET,
      purpose: "reply",
    });
  });

  it("treats a refusal as a refusal, counted by category, with no retry", async () => {
    const { model, metrics, create } = modelWith(answer("", "refusal", "general_harms"));
    await expect(model.kimochiMemo(input())).resolves.toEqual({ kind: "refused" });
    expect(metrics.count).toHaveBeenCalledWith("wrap_up_refusal", { category: "general_harms" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("retries once after an invalid answer", async () => {
    const { model, metrics } = modelWith(answer(JSON.stringify({ memo: "x" })), answer(memoJson("ふたつめ")));
    await expect(model.kimochiMemo(input())).resolves.toEqual({ kind: "ok", kimochiMemo: "ふたつめ" });
    expect(metrics.count).toHaveBeenCalledWith("wrap_up_failure", { kind: "invalid_output", attempt: 0 });
  });

  it("retries once after an answer that isn't JSON, then gives up", async () => {
    const { model, create } = modelWith(answer("not json"), answer(memoJson("   ")));
    await expect(model.kimochiMemo(input())).resolves.toEqual({ kind: "failed" });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("reports the day's budget as out of budget, not a failure", async () => {
    const { model, metrics } = modelWith(new GateClosedError("budget"));
    await expect(model.kimochiMemo(input())).resolves.toEqual({ kind: "out_of_budget" });
    expect(metrics.count).not.toHaveBeenCalled();
  });

  it("counts other failures by kind and status, but not a person leaving", async () => {
    const failing = modelWith(new APIError(529, undefined, "overloaded", new Headers()));
    await expect(failing.model.kimochiMemo(input())).resolves.toEqual({ kind: "failed" });
    expect(failing.metrics.count).toHaveBeenCalledWith("wrap_up_failure", { kind: "api_error", status: 529 });

    const left = modelWith(new APIUserAbortError());
    await expect(left.model.kimochiMemo(input())).resolves.toEqual({ kind: "failed" });
    expect(left.metrics.count).not.toHaveBeenCalled();
  });

  it("counts a refusal with no category as none", async () => {
    const { model, metrics } = modelWith(answer("", "refusal"));
    await model.kimochiMemo(input());
    expect(metrics.count).toHaveBeenCalledWith("wrap_up_refusal", { category: "none" });
  });
});

describe("fitMemo", () => {
  it("keeps a memo within the limit as it is, trimmed", () => {
    expect(fitMemo("  くやしかった。  ")).toBe("くやしかった。");
  });

  it("cuts a memo a little over the limit at the last line or sentence end", () => {
    const memo = `${"あ".repeat(250)}。${"い".repeat(100)}`;
    expect(fitMemo(memo)).toBe(`${"あ".repeat(250)}。`);
    expect(fitMemo(memo)?.length).toBeLessThanOrEqual(KIMOCHI_MEMO_MAX_CHARS);
  });

  it("gives up on an empty memo, or one with no place to cut in its second half", () => {
    expect(fitMemo("   ")).toBeUndefined();
    expect(fitMemo("あ".repeat(400))).toBeUndefined();
  });
});
