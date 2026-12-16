import type Anthropic from "@anthropic-ai/sdk";
import type {
  Message,
  MessageCreateParamsNonStreaming,
  RawMessageStreamEvent,
} from "@anthropic-ai/sdk/resources/messages/messages";

// The two Anthropic calls Hidamari makes, behind a narrow interface: the adapters depend on this,
// tests use fakes, and the per-instance spending ceiling (GatedAnthropic, 06 §8) wraps it in one place.

export type StreamParams = Omit<Anthropic.MessageCreateParamsStreaming, "stream">;

export interface RequestOptions {
  signal?: AbortSignal;
  maxRetries?: number;
  timeout?: number;
}

export interface AnthropicCalls {
  /** A streamed reply (the chat). */
  stream(params: StreamParams, options: RequestOptions): Promise<AsyncIterable<RawMessageStreamEvent>>;
  /** A single response (the safety classifier). */
  create(params: MessageCreateParamsNonStreaming, options: RequestOptions): Promise<Message>;
}

export function anthropicCalls(client: Anthropic): AnthropicCalls {
  return {
    stream: (params, options) => client.messages.create({ ...params, stream: true }, options),
    create: (params, options) => client.messages.create(params, options),
  };
}
