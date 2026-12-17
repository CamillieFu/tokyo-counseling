import { POST as chatRoute } from "../../app/api/chat/route";
import { POST as wrapUpRoute } from "../../app/api/chat/wrap-up/route";
import type { Locale } from "@/core/contracts/chat";
import { EMPTY_CONVERSATION, reduce, type Action, type Conversation } from "@/ui/chat/conversation";
import { runTurn } from "@/ui/chat/client";
import { requestWrapUp, type WrapUpOutcome } from "@/ui/chat/wrap-up";

// Runs a conversation the way a person's browser would (NFR-S4): the screen's own reducer and history
// builder, through the real routes, the real composition root, the real crisis rules and contact
// selection. Only the model is whatever the root chooses: the scripted mock without a key, Claude with one.

const ORIGIN = "http://localhost:3000";

/** The browser's fetch, answered by the real route handlers in this process. */
const inProcessFetch: typeof fetch = async (input, init) => {
  const path = String(input);
  const request = new Request(`${ORIGIN}${path}`, {
    ...init,
    headers: { ...(init?.headers as Record<string, string>), origin: ORIGIN },
  });
  if (path === "/api/chat") return chatRoute(request);
  if (path === "/api/chat/wrap-up") return wrapUpRoute(request);
  return new Response("not found", { status: 404 });
};

/** What the person saw after one of their messages. */
export interface TurnSeen {
  said: string;
  reply: string;
  /** "done", or the error code the screen showed. */
  ended: string;
  mode: Conversation["mode"];
  card: boolean;
  contacts: readonly string[];
  forSomeoneElse: boolean;
  /** The gentle card (a passive wish to disappear): listening lines first, 119/110 in a small line. */
  gentle: boolean;
}

export interface ConversationSeen {
  turns: TurnSeen[];
  wrapUp?: WrapUpOutcome;
}

export async function runConversation(input: {
  said: readonly string[];
  locale: Locale;
  wrapUp?: boolean;
}): Promise<ConversationSeen> {
  let conversation: Conversation = EMPTY_CONVERSATION;
  const dispatch = (action: Action) => {
    conversation = reduce(conversation, action);
  };
  const turns: TurnSeen[] = [];
  for (const text of input.said) {
    await runTurn({
      text,
      fromDraft: true,
      conversation,
      locale: input.locale,
      dispatch,
      signal: new AbortController().signal,
      fetchImpl: inProcessFetch,
    });
    const last = conversation.messages.at(-1);
    turns.push({
      said: text,
      reply: last?.role === "assistant" ? last.content : "",
      ended: conversation.error ?? "done",
      mode: conversation.mode,
      card: conversation.support.show,
      contacts: conversation.support.resourceIds,
      forSomeoneElse: conversation.support.forSomeoneElse === true,
      gentle: conversation.support.gentle === true,
    });
  }
  const wrapUp = input.wrapUp
    ? await requestWrapUp({
        conversation,
        locale: input.locale,
        signal: new AbortController().signal,
        fetchImpl: inProcessFetch,
      })
    : undefined;
  return { turns, ...(wrapUp ? { wrapUp } : {}) };
}
