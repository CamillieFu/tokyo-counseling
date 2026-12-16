import { APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import { z } from "zod";
import type { AnthropicCalls } from "@/adapters/anthropic/client";
import { CLASSIFIER_SCHEMA, CLASSIFIER_SYSTEM_PROMPT } from "@/principles/classifier-prompt";
import type { Metrics } from "@/ports/metrics";
import {
  CLASSIFIER_TIMEOUT_MS,
  type ClassifierResult,
  type SafetyClassifier,
} from "@/ports/safety-classifier";

// The parallel safety classifier (06 §5): a fast model that only names categories. No retries and a
// hard timeout (the SDK's defaults would turn 2 s into about 6 s); a refusal is a safety signal.

const answerSchema = z
  .object({ categories: z.array(z.string()).max(20), minor_likely: z.boolean() })
  .strict();

/**
 * The conversation as data: one JSON array, so nothing a person writes can close a tag or pose as an
 * instruction to the classifier.
 */
export function conversationAsData(messages: readonly { role: string; content: string }[]): string {
  // "<" escaped too, so a message containing "</conversation>" can't even look like the end of the data.
  const json = JSON.stringify(messages.map(({ role, content }) => ({ role, content }))).replaceAll(
    "<",
    "\\u003c",
  );
  return `<conversation>\n${json}\n</conversation>`;
}

/**
 * Why a classify call failed, for the failure counter: a rejected request (a 400 here would silently
 * turn every turn rules-only) must look different from an ordinary timeout.
 */
export function failureKind(error: unknown): { kind: string; status?: number } {
  if (error instanceof APIUserAbortError) return { kind: "aborted" };
  if (error instanceof APIConnectionTimeoutError) return { kind: "timeout" };
  if (error instanceof APIError)
    return { kind: "api_error", ...(error.status ? { status: error.status } : {}) };
  if (error instanceof SyntaxError) return { kind: "invalid_output" };
  return { kind: "other" };
}

export function createAnthropicSafetyClassifier({
  calls,
  model,
  metrics,
}: {
  calls: AnthropicCalls;
  model: string;
  metrics: Metrics;
}): SafetyClassifier {
  return {
    async classify({ messages, signal }): Promise<ClassifierResult> {
      try {
        const response = await calls.create(
          {
            model,
            max_tokens: 256,
            thinking: { type: "disabled" },
            output_config: {
              effort: "low",
              format: { type: "json_schema", schema: { ...CLASSIFIER_SCHEMA } },
            },
            system: [{ type: "text", text: CLASSIFIER_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
            messages: [{ role: "user", content: conversationAsData(messages) }],
          },
          { signal, maxRetries: 0, timeout: CLASSIFIER_TIMEOUT_MS },
        );
        if (response.stop_reason === "refusal") {
          metrics.count("classifier_refusal", { category: response.stop_details?.category ?? "none" });
          return { kind: "refused" };
        }
        const text = response.content.find((block) => block.type === "text");
        const parsed = answerSchema.safeParse(text?.type === "text" ? JSON.parse(text.text) : undefined);
        if (parsed.success) {
          return { kind: "ok", categories: parsed.data.categories, minorLikely: parsed.data.minor_likely };
        }
        metrics.count("classifier_failure", { kind: "invalid_output" });
        return { kind: "failed" };
      } catch (error) {
        // Rules only for this turn, never a user-visible error; counted, so a broken setting gets noticed.
        metrics.count("classifier_failure", failureKind(error));
        return { kind: "failed" };
      }
    },
  };
}
