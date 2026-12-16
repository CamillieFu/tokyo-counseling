import type { StopReason as AnthropicStopReason } from "@anthropic-ai/sdk/resources/messages/messages";
import type { AnthropicCalls } from "@/adapters/anthropic/client";
import { buildSystemPrompt, buildTurnContext } from "@/principles/prompt";
import type { ChatModel, ChatModelEvent, StopReason } from "@/ports/chat-model";

// The reply model (06 §6): Claude, streamed. Effort low keeps the first words fast; the system prompt
// and the conversation are cached, and the per-turn context goes last so it never breaks the cache.

export const REPLY_MAX_TOKENS = 1_024;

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
}: {
  calls: AnthropicCalls;
  model: string;
}): ChatModel {
  return {
    async *stream(input): AsyncGenerator<ChatModelEvent> {
      const messages = input.messages.map((message, index) =>
        index === input.messages.length - 1
          ? {
              role: message.role,
              // Breakpoint on the latest message: next turn reads the whole conversation from cache.
              content: [
                {
                  type: "text" as const,
                  text: message.content,
                  cache_control: { type: "ephemeral" as const },
                },
              ],
            }
          : { role: message.role, content: message.content },
      );
      const events = await calls.stream(
        {
          model,
          max_tokens: REPLY_MAX_TOKENS,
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
        { signal: input.signal, maxRetries: 1 },
      );
      let stop: StopReason | undefined;
      for await (const event of events) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          yield { type: "text", delta: event.delta.text };
        } else if (event.type === "message_delta" && event.delta.stop_reason) {
          stop = toStopReason(event.delta.stop_reason);
        }
      }
      yield { type: "stop", reason: stop ?? "max_tokens" };
    },
  };
}
