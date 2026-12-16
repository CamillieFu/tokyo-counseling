import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { anthropicCalls } from "@/adapters/anthropic/client";

describe("anthropicCalls", () => {
  it("streams with stream: true and creates without it, passing request options through", async () => {
    const create = vi.fn(async () => "response");
    const calls = anthropicCalls({ messages: { create } } as unknown as Anthropic);
    const params = { model: "m", max_tokens: 1, messages: [] };
    const options = { maxRetries: 1 };
    await calls.stream(params, options);
    await calls.create(params, options);
    expect(create.mock.calls).toEqual([
      [{ ...params, stream: true }, options],
      [params, options],
    ]);
  });
});
