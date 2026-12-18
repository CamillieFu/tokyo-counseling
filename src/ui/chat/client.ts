import "@/core/contracts/browser-parsing";
import {
  chatEventSchema,
  errorBodySchema,
  type ChatEvent,
  type ChatRequest,
  type ErrorCode,
} from "@/core/contracts/chat";
import { historyFor, type Action, type Conversation, type SupportState } from "@/ui/chat/conversation";

// Talking to POST /api/chat (03 §4): send the history and the token, read the NDJSON stream, and turn
// everything that can go wrong into a calm code. Nothing here logs message content.

export type PostResult =
  | { kind: "stream"; events: AsyncGenerator<ChatEvent> }
  | {
      kind: "failed";
      code: ErrorCode | "offline";
      support?: SupportState;
      state?: string;
    };

/** One event per line; a line that isn't a valid event is skipped, never shown. */
export async function* readNdjson(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const parse = (line: string): ChatEvent | undefined => {
    if (line.trim() === "") return undefined;
    try {
      const parsed = chatEventSchema.safeParse(JSON.parse(line));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }); // a character split across chunks stays whole
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const event = parse(line);
        if (event) yield event;
      }
    }
    const last = parse(buffer + decoder.decode());
    if (last) yield last;
  } finally {
    reader.releaseLock();
  }
}

export async function postChat(
  request: ChatRequest,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<PostResult> {
  let response: Response;
  try {
    response = await fetchImpl("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
  } catch {
    return { kind: "failed", code: "offline" };
  }
  if (response.ok && response.body) return { kind: "stream", events: readNdjson(response.body) };
  try {
    const parsed = errorBodySchema.safeParse(await response.json());
    if (parsed.success) {
      return {
        kind: "failed",
        code: parsed.data.error.code,
        ...(parsed.data.support ? { support: parsed.data.support } : {}),
        ...(parsed.data.state ? { state: parsed.data.state } : {}),
      };
    }
  } catch {
    // Not our JSON: a proxy or the platform answered.
  }
  return { kind: "failed", code: response.status >= 500 ? "upstream_unavailable" : "internal" };
}

/**
 * One turn, start to finish: dispatches the send, then every event, and turns a stream that breaks or
 * ends without `done` into `upstream_unavailable`. A turn cancelled by the person (start over, leaving
 * the page) ends silently.
 */
export async function runTurn(input: {
  text: string;
  /** The text came from the box, which then empties; a starter tap keeps what was typed. */
  fromDraft?: boolean;
  conversation: Conversation;
  locale: ChatRequest["locale"];
  dispatch: (action: Action) => void;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const { text, conversation, locale, dispatch, signal } = input;
  dispatch({ type: "send", text, ...(input.fromDraft ? { fromDraft: true } : {}) });
  const request: ChatRequest = {
    messages: historyFor(conversation.messages, text),
    locale,
    ...(conversation.state ? { state: conversation.state } : {}),
  };
  const result = await postChat(request, signal, input.fetchImpl);
  if (signal.aborted) return;
  if (result.kind === "failed") {
    const { kind: _kind, ...failure } = result;
    dispatch({ type: "failed", ...failure });
    return;
  }
  let finished = false;
  try {
    for await (const event of result.events) {
      if (signal.aborted) return;
      dispatch({ type: "event", event });
      if (event.type === "done" || event.type === "error") finished = true;
    }
  } catch {
    if (signal.aborted) return;
  }
  if (!finished) dispatch({ type: "event", event: { type: "error", code: "upstream_unavailable" } });
}
