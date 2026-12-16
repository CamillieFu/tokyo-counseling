import {
  MAX_MESSAGES,
  type ChatEvent,
  type ChatMessage,
  type ConversationMode,
  type ErrorCode,
} from "@/core/contracts/chat";

// The chat screen's state, as a pure reducer (FR1, FR5, FR8, FR9): what's on screen, what goes back to
// the server, and what's kept in sessionStorage. No React, no browser APIs, so every rule is testable.

export interface UiMessage {
  role: "user" | "assistant";
  content: string;
  /** The server's signature on a complete reply; replies without one aren't sent to Claude again. */
  sig?: string;
  /** The reply hit its length cap (06 §3). */
  cutOff?: true;
}

export interface SupportState {
  /** Once true, stays true for the conversation, including after the idle wipe (FR5). */
  show: boolean;
  /** Display order, as the server decided it. */
  resourceIds: readonly string[];
}

export interface Conversation {
  messages: readonly UiMessage[];
  /** The signed conversation token from the last event that carried one (03 §4). */
  state?: string;
  mode: ConversationMode;
  support: SupportState;
  status: "idle" | "sending" | "streaming";
  /** The last failure, as a code the screen turns into calm words; `offline` when nothing answered. */
  error?: ErrorCode | "offline";
  /** Text that didn't send, kept so the person can retry (FR9). */
  draft: string;
}

export const EMPTY_CONVERSATION: Conversation = {
  messages: [],
  mode: "anonymous",
  support: { show: false, resourceIds: [] },
  status: "idle",
  draft: "",
};

export type Action =
  | { type: "send"; text: string }
  | { type: "event"; event: ChatEvent }
  /** The request failed before any reply text arrived. */
  | {
      type: "failed";
      code: ErrorCode | "offline";
      support?: { show: boolean; resourceIds: readonly string[] };
      state?: string;
    }
  | { type: "draft"; text: string }
  /** A conversation reloaded from sessionStorage; a reply that was streaming when the page closed is kept as is. */
  | { type: "restore"; conversation: Pick<Conversation, "messages" | "state" | "mode" | "support"> }
  | { type: "reset" };

/**
 * Support only ever grows within a conversation: the server's latest order first, then anything shown
 * earlier that it no longer lists. A later event can add contacts or show the card, never hide it.
 */
export function mergeSupport(current: SupportState, incoming: SupportState): SupportState {
  const resourceIds = [
    ...incoming.resourceIds,
    ...current.resourceIds.filter((id) => !incoming.resourceIds.includes(id)),
  ];
  return { show: current.show || incoming.show, resourceIds };
}

function withLastAssistant(messages: readonly UiMessage[], update: (message: UiMessage) => UiMessage) {
  const last = messages.at(-1);
  if (last?.role !== "assistant") return messages;
  return [...messages.slice(0, -1), update(last)];
}

/** Undo an unanswered send: the person's text goes back into the box, ready to retry (FR9). */
function restoreUnanswered(conversation: Conversation): Pick<Conversation, "messages" | "draft"> {
  const messages = [...conversation.messages];
  if (messages.at(-1)?.role === "assistant" && messages.at(-1)?.content === "") messages.pop();
  const unanswered = messages.at(-1)?.role === "user" ? messages.pop() : undefined;
  return { messages, draft: unanswered?.content ?? conversation.draft };
}

export function reduce(conversation: Conversation, action: Action): Conversation {
  switch (action.type) {
    case "draft":
      return { ...conversation, draft: action.text };
    case "reset":
      return EMPTY_CONVERSATION;
    case "restore":
      return {
        ...EMPTY_CONVERSATION,
        ...action.conversation,
        messages: action.conversation.messages.filter((message) => message.content !== ""),
      };
    case "send":
      return {
        ...conversation,
        messages: [
          ...conversation.messages,
          { role: "user", content: action.text },
          { role: "assistant", content: "" },
        ],
        status: "sending",
        error: undefined,
        draft: "",
      };
    case "failed":
      return {
        ...conversation,
        ...restoreUnanswered(conversation),
        status: "idle",
        error: action.code,
        state: action.state ?? conversation.state,
        support: action.support ? mergeSupport(conversation.support, action.support) : conversation.support,
      };
    case "event":
      return applyEvent(conversation, action.event);
  }
}

function applyEvent(conversation: Conversation, event: ChatEvent): Conversation {
  switch (event.type) {
    case "meta":
      return {
        ...conversation,
        mode: event.mode,
        state: event.state,
        support: mergeSupport(conversation.support, event.support),
        status: "streaming",
      };
    case "support":
      return {
        ...conversation,
        mode: event.mode ?? conversation.mode,
        state: event.state,
        support: mergeSupport(conversation.support, { show: true, resourceIds: event.resourceIds }),
      };
    case "text":
      return {
        ...conversation,
        status: "streaming",
        messages: withLastAssistant(conversation.messages, (m) => ({
          ...m,
          content: m.content + event.delta,
        })),
      };
    case "done":
      return {
        ...conversation,
        state: event.state,
        status: "idle",
        messages: withLastAssistant(conversation.messages, (m) => ({
          ...m,
          ...(event.sig ? { sig: event.sig } : {}),
          ...(event.cutOff ? { cutOff: true as const } : {}),
        })),
      };
    case "error": {
      // A reply that broke after some text stays on screen, unsigned; one that broke before any text
      // goes back into the box for a retry.
      const replied = (conversation.messages.at(-1)?.content ?? "") !== "";
      return replied
        ? { ...conversation, status: "idle", error: event.code }
        : { ...conversation, ...restoreUnanswered(conversation), status: "idle", error: event.code };
    }
  }
}

/**
 * The history sent with a new message: alternating, starting with the person, within the server's
 * 100-message limit. Unsigned replies are still sent (the server drops them from what Claude sees),
 * but they must be non-empty, and so must everything else.
 */
export function historyFor(messages: readonly UiMessage[], text: string): ChatMessage[] {
  const history: ChatMessage[] = [];
  for (const message of messages) {
    if (message.content.trim() === "") continue;
    const expected = history.length % 2 === 0 ? "user" : "assistant";
    if (message.role !== expected) continue;
    history.push(
      message.role === "assistant"
        ? { role: "assistant", content: message.content, ...(message.sig ? { sig: message.sig } : {}) }
        : { role: "user", content: message.content },
    );
  }
  if (history.at(-1)?.role === "user") history.pop();
  history.push({ role: "user", content: text });
  const recent = history.slice(-(MAX_MESSAGES - 1)); // an odd count, so it can start with the person
  return recent[0]?.role === "assistant" ? recent.slice(1) : recent;
}
