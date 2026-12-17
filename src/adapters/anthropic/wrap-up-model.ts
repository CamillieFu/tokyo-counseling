import { z } from "zod";
import { GateClosedError, type GatedCalls } from "@/adapters/anthropic/gated";
import { failureKind } from "@/adapters/anthropic/errors";
import { conversationAsData } from "@/adapters/anthropic/safety-classifier";
import { fitMemo } from "@/core/chat/kimochi-memo";
import { KIMOCHI_MEMO_SCHEMA, kimochiMemoPrompt } from "@/principles/wrap-up-prompt";
import type { Metrics } from "@/ports/metrics";
import type { KimochiMemoResult, WrapUpModel } from "@/ports/wrap-up-model";

// The wrap-up (06 §9): Claude writes the teen's きもちメモ as structured output. One retry on an
// invalid answer, then a calm error; every attempt goes through the spending gate (§8).

export const WRAP_UP_MAX_TOKENS = 512;
export const WRAP_UP_TIMEOUT_MS = 30_000;

const answerSchema = z.object({ kimochi_memo: z.string() }).strict();

export function createAnthropicWrapUpModel({
  calls,
  model,
  metrics,
}: {
  calls: GatedCalls;
  model: string;
  metrics: Metrics;
}): WrapUpModel {
  return {
    async kimochiMemo({ messages, language, signal, budget }): Promise<KimochiMemoResult> {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const response = await calls.create(
            {
              model,
              max_tokens: WRAP_UP_MAX_TOKENS,
              output_config: {
                effort: "low",
                format: { type: "json_schema", schema: { ...KIMOCHI_MEMO_SCHEMA } },
              },
              system: [{ type: "text", text: kimochiMemoPrompt(language) }],
              messages: [{ role: "user", content: conversationAsData(messages) }],
            },
            { signal, maxRetries: 1, timeout: WRAP_UP_TIMEOUT_MS, budget, purpose: "reply" },
          );
          if (response.stop_reason === "refusal") {
            metrics.count("wrap_up_refusal", { category: response.stop_details?.category ?? "none" });
            return { kind: "refused" };
          }
          if (response.stop_reason === "max_tokens") {
            // Cut off mid-answer: the same request would be cut off again, so no retry.
            metrics.count("wrap_up_failure", { kind: "max_tokens", attempt });
            return { kind: "failed" };
          }
          const text = response.content.find((block) => block.type === "text");
          const parsed = answerSchema.safeParse(text?.type === "text" ? JSON.parse(text.text) : undefined);
          const memo = parsed.success ? fitMemo(parsed.data.kimochi_memo) : undefined;
          if (memo) return { kind: "ok", kimochiMemo: memo };
          metrics.count("wrap_up_failure", { kind: "invalid_output", attempt });
        } catch (error) {
          if (error instanceof GateClosedError) {
            return error.reason === "budget" ? { kind: "out_of_budget" } : { kind: "busy" };
          }
          const failure = failureKind(error, signal);
          if (failure.kind !== "aborted") metrics.count("wrap_up_failure", { ...failure, attempt });
          // Bad JSON gets its one retry like any invalid answer; anything else ends here.
          if (!(error instanceof SyntaxError)) return { kind: "failed" };
        }
      }
      return { kind: "failed" };
    },
  };
}
