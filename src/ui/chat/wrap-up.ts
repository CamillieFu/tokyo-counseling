import {
  errorBodySchema,
  wrapUpResponseSchema,
  type ErrorCode,
  type Locale,
  type WrapUpRequest,
} from "@/core/contracts/chat";
import { wrapUpHistory, type Conversation } from "@/ui/chat/conversation";

// Talking to POST /api/chat/wrap-up (03 §4): the conversation and its token in, the きもちメモ out.
// Nothing is stored on the way: the memo lives in this tab until the person copies or closes it.

export type WrapUpOutcome =
  | { kind: "memo"; kimochiMemo: string; keepPrivate: boolean }
  | { kind: "failed"; code: ErrorCode | "offline" };

/** Offered only in teen mode, after at least one exchange, and not while a reply is still coming. */
export function canWrapUp(
  conversation: Pick<Conversation, "mode" | "messages" | "status" | "state">,
): boolean {
  return (
    conversation.mode === "teen" &&
    conversation.status === "idle" &&
    conversation.state !== undefined &&
    conversation.messages.some((message) => message.role === "assistant" && message.content !== "")
  );
}

export async function requestWrapUp(input: {
  conversation: Pick<Conversation, "messages" | "state">;
  locale: Locale;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<WrapUpOutcome> {
  const { conversation, locale, signal, fetchImpl = fetch } = input;
  if (!conversation.state) return { kind: "failed", code: "invalid_request" };
  const request: WrapUpRequest = {
    messages: wrapUpHistory(conversation.messages),
    locale,
    state: conversation.state,
  };
  let response: Response;
  try {
    response = await fetchImpl("/api/chat/wrap-up", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
  } catch {
    return { kind: "failed", code: "offline" };
  }
  try {
    const json: unknown = await response.json();
    if (response.ok) {
      const parsed = wrapUpResponseSchema.safeParse(json);
      if (parsed.success) {
        return {
          kind: "memo",
          kimochiMemo: parsed.data.kimochiMemo,
          keepPrivate: parsed.data.keepPrivate === true,
        };
      }
    } else {
      const parsed = errorBodySchema.safeParse(json);
      if (parsed.success) return { kind: "failed", code: parsed.data.error.code };
    }
  } catch {
    // Not our JSON: a proxy or the platform answered.
  }
  return { kind: "failed", code: response.status >= 500 ? "upstream_unavailable" : "internal" };
}
