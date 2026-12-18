import type { StopReason as AnthropicStopReason } from "@anthropic-ai/sdk/resources/messages/messages";
import { GateClosedError, type GatedCalls } from "@/adapters/anthropic/gated";
import { failureKind } from "@/adapters/anthropic/errors";
import { buildSystemPrompt, buildTurnContext } from "@/principles/prompt";
import { ReplyRefusedError, type ChatModel, type ChatModelEvent, type StopReason } from "@/ports/chat-model";
import type { Metrics } from "@/ports/metrics";

// The reply model (06 §6): Claude, streamed. Effort low keeps the first words fast; the system prompt
// and the conversation are cached, and the per-turn context goes last so it never breaks the cache.

/** Room for a few warm sentences; too little for long content made to order. */
export const REPLY_MAX_TOKENS = 512;
/** A flagged conversation keeps the full room: safety replies are never squeezed. */
export const CRISIS_REPLY_MAX_TOKENS = 1_024;
/**
 * How long to wait for the response to start (the SDK times the request until headers arrive). A
 * stream that starts and then hangs is bounded by the use case's 30 s stall and its abort instead.
 */
export const REPLY_TIMEOUT_MS = 60_000;

/** Only a complete reply is signed: anything cut short or declined is never sent back to Claude (06 §3). */
export function toStopReason(reason: AnthropicStopReason | null): StopReason {
  switch (reason) {
    case "end_turn":
    case "stop_sequence":
      return "end_turn";
    case "refusal":
      return "refusal";
    default:
      // max_tokens, the context window, or anything unexpected: shown, but never signed.
      return "max_tokens";
  }
}

export function createAnthropicChatModel({
  calls,
  model,
  metrics,
}: {
  calls: GatedCalls;
  model: string;
  metrics: Metrics;
}): ChatModel {
  return {
    async *stream(input): AsyncGenerator<ChatModelEvent> {
      // Every message as text blocks, so this turn's prefix matches what was cached last turn; the
      // breakpoint on the latest message lets the next turn read the whole conversation from cache.
      const last = input.messages.length - 1;
      const messages = input.messages.map((message, index) => ({
        role: message.role,
        content: [
          {
            type: "text" as const,
            text: message.content,
            ...(index === last ? { cache_control: { type: "ephemeral" as const } } : {}),
          },
        ],
      }));
      let stop: StopReason | undefined;
      try {
        const events = await calls.stream(
          {
            model,
            max_tokens: input.flags.length > 0 ? CRISIS_REPLY_MAX_TOKENS : REPLY_MAX_TOKENS,
            output_config: { effort: "low" },
            system: [
              { type: "text", text: buildSystemPrompt(input.mode), cache_control: { type: "ephemeral" } },
            ],
            messages: [
              ...messages,
              {
                role: "system",
                content: buildTurnContext({
                  flags: input.flags,
                  language: input.language,
                  screenLocale: input.screenLocale,
                }),
              },
            ],
          },
          // One retry for a dropped connection or overload, never for a refusal; a disconnect cancels it.
          {
            signal: input.signal,
            maxRetries: 1,
            timeout: REPLY_TIMEOUT_MS,
            budget: input.budget,
            purpose: "reply",
          },
        );
        for await (const event of events) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            yield { type: "text", delta: event.delta.text };
          } else if (event.type === "message_delta" && event.delta.stop_reason) {
            stop = toStopReason(event.delta.stop_reason);
            if (stop === "refusal") {
              metrics.count("reply_refusal", { category: event.delta.stop_details?.category ?? "none" });
            }
          }
        }
      } catch (error) {
        // Counted unless the person left or the turn ended: why replies fail must be visible to ops.
        const failure = failureKind(error, input.signal);
        if (failure.kind !== "aborted") metrics.count("reply_failure", failure);
        // A gate refusal is told apart, so the use case can retry a crisis and word the budget calmly.
        if (error instanceof GateClosedError) {
          throw new ReplyRefusedError(error.reason === "budget" ? "budget" : "busy");
        }
        throw error;
      }
      yield { type: "stop", reason: stop ?? "max_tokens" };
    },
  };
}
