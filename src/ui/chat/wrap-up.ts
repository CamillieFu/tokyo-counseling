import "@/core/contracts/browser-parsing";
import {
  errorBodySchema,
  wrapUpResponseSchema,
  type ErrorCode,
  type Locale,
  type WrapUpRequest,
  type WrapUpResponse,
} from "@/core/contracts/chat";
import { wrapUpHistory, type Conversation } from "@/ui/chat/conversation";

type MemoCare = NonNullable<WrapUpResponse["care"]>;

// Talking to POST /api/chat/wrap-up (03 §4): the conversation and its token in, the きもちメモ out.
// Nothing is stored on the way: the memo lives in this tab until the person copies or closes it.

export type WrapUpOutcome =
  | { kind: "memo"; kimochiMemo: string; care: MemoCare | undefined }
  | { kind: "failed"; code: ErrorCode | "offline" };

/** Offered only in teen mode, after a signed reply, and not while a reply is still coming. */
export function canWrapUp(
  conversation: Pick<Conversation, "mode" | "messages" | "status" | "state">,
): boolean {
  return (
    conversation.mode === "teen" &&
    conversation.status === "idle" &&
    conversation.state !== undefined &&
    // A signed reply: the server requires one, and a conversation whose only reply was a refusal line
    // would otherwise fail every time.
    conversation.messages.some((message) => message.role === "assistant" && message.sig !== undefined)
  );
}

/**
 * What the memo screen shows around the memo (FR13.11, FR5.2). A flagged teen gets a fixed line pointing
 * to help first, advice to keep it private, and copying demoted with a warning; otherwise the open
 * advice (copy, screenshot, show an adult, paste it next time) and a plain Copy button.
 */
export function memoScreen(care: MemoCare | undefined): {
  pointer: "wrapUpDanger" | "wrapUpSupport" | "wrapUpFriend" | undefined;
  advice: "wrapUpKeep" | "wrapUpKeepPrivate";
  copy: "button" | "anyway";
} {
  if (!care) return { pointer: undefined, advice: "wrapUpKeep", copy: "button" };
  // Worried about a friend: the memo is how they'll tell an adult, so it stays open.
  if (care === "friend") return { pointer: "wrapUpFriend", advice: "wrapUpKeep", copy: "button" };
  return {
    pointer: care === "danger" ? "wrapUpDanger" : "wrapUpSupport",
    advice: "wrapUpKeepPrivate",
    copy: "anyway",
  };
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
        return { kind: "memo", kimochiMemo: parsed.data.kimochiMemo, care: parsed.data.care };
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
