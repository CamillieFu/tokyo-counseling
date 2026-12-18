import {
  chatMessageSchema,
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
  /**
   * Someone else may be involved (FR5.1), so the card's lead covers both people. Only the reply
   * stream changes it (the server's latest answer, e.g. immediate danger turns it off); an error
   * response, which doesn't carry it, leaves it as it was.
   */
  forSomeoneElse?: true;
  /** A passive wish to disappear: listening lines first, 119/110 in one small line, while the latest answer says so. */
  gentle?: true;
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
  /** `fromDraft`: the text came from the box (clear it); a starter tap leaves whatever was typed. */
  | { type: "send"; text: string; fromDraft?: boolean }
  | { type: "event"; event: ChatEvent }
  /** The request failed before any reply text arrived. */
  | {
      type: "failed";
      code: ErrorCode | "offline";
      support?: SupportState;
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
export function mergeSupport(
  current: SupportState,
  incoming: SupportState,
  { fromStream = true }: { fromStream?: boolean } = {},
): SupportState {
  const resourceIds = [
    ...incoming.resourceIds,
    ...current.resourceIds.filter((id) => !incoming.resourceIds.includes(id)),
  ];
  const forSomeoneElse = fromStream && incoming.show ? incoming.forSomeoneElse : current.forSomeoneElse;
  // Gentle only while the latest answer says so. Only the reply stream, which reads the whole signed
  // conversation, can turn it on; an error response (which may see only the last few messages) can
  // only turn it off, so a stronger message, even a rejected one, brings 119/110 back to the top.
  const gentle = !incoming.show
    ? current.gentle
    : fromStream
      ? incoming.gentle
      : current.gentle && incoming.gentle;
  return {
    show: current.show || incoming.show,
    resourceIds,
    ...(forSomeoneElse ? { forSomeoneElse } : {}),
    ...(gentle ? { gentle } : {}),
  };
}

function withLastAssistant(messages: readonly UiMessage[], update: (message: UiMessage) => UiMessage) {
  const last = messages.at(-1);
  if (last?.role !== "assistant") return messages;
  return [...messages.slice(0, -1), update(last)];
}

/**
 * Undo an unanswered send: the person's text goes back into the box, ready to retry (FR9), ahead of
 * anything they typed while waiting, so nothing they wrote is lost.
 */
function restoreUnanswered(
  conversation: Pick<Conversation, "messages" | "draft">,
): Pick<Conversation, "messages" | "draft"> {
  const messages = [...conversation.messages];
  if (messages.at(-1)?.role === "assistant" && messages.at(-1)?.content === "") messages.pop();
  const unanswered = messages.at(-1)?.role === "user" ? messages.pop() : undefined;
  const draft = [unanswered?.content, conversation.draft].filter((text) => text).join("\n");
  return { messages, draft };
}

/** Sending again can't help while Hidamari rests: the screen offers contacts instead of Retry. */
export function isResting(error: Conversation["error"]): boolean {
  return error === "resting" || error === "resting_crisis" || error === "paused";
}

/**
 * In a crisis, or while the kill switch is on, the pause is said inside the conversation, as a calm note
 * right above the support card it points to, rather than as an error at the bottom of the screen.
 */
export function noticeInChat(conversation: Pick<Conversation, "error" | "support">): boolean {
  return (
    (conversation.error === "resting_crisis" || conversation.error === "paused") && conversation.support.show
  );
}

/** One piece of the error banner's wording (`src/i18n/messages.ts`). */
export type BannerLine =
  NonNullable<Conversation["error"]> | "unavailableWithSupport" | "restingCrisisChat" | "draftKept";

/**
 * What the error banner says. With the card showing, a connection failure points to the contacts
 * first; while resting, it says the message wasn't lost, and mentions chat only when one is shown.
 */
export function bannerLines(
  conversation: Pick<Conversation, "error" | "draft" | "support">,
  chatShown: boolean,
): BannerLine[] {
  const { error } = conversation;
  if (!error) return [];
  if (error === "upstream_unavailable" && conversation.support.show) return ["unavailableWithSupport"];
  const lines: BannerLine[] = [error];
  if (error === "resting_crisis" && chatShown) lines.push("restingCrisisChat");
  if (isResting(error) && conversation.draft) lines.push("draftKept");
  return lines;
}

export function reduce(conversation: Conversation, action: Action): Conversation {
  switch (action.type) {
    case "draft":
      return { ...conversation, draft: action.text };
    case "reset":
      return EMPTY_CONVERSATION;
    case "restore":
      // A reply that was streaming when the page closed never finished: its question goes back into
      // the box, so later replies can't be paired with the wrong question.
      return {
        ...EMPTY_CONVERSATION,
        ...action.conversation,
        ...restoreUnanswered({ messages: action.conversation.messages, draft: "" }),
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
        draft: action.fromDraft ? "" : conversation.draft,
      };
    case "failed":
      return {
        ...conversation,
        ...restoreUnanswered(conversation),
        status: "idle",
        error: action.code,
        state: action.state ?? conversation.state,
        support: action.support
          ? mergeSupport(conversation.support, action.support, { fromStream: false })
          : conversation.support,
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
        // The card shows only when there are contacts; teen mode switching on alone sends none.
        support: mergeSupport(conversation.support, {
          show: event.resourceIds.length > 0,
          resourceIds: event.resourceIds,
          ...(event.forSomeoneElse ? { forSomeoneElse: true as const } : {}),
          ...(event.gentle ? { gentle: true as const } : {}),
        }),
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

/** The messages the server will accept, alternating from the person, each question with its answer. */
function pairedHistory(messages: readonly UiMessage[]): ChatMessage[] {
  const history: ChatMessage[] = [];
  for (const message of messages) {
    const expected = history.length % 2 === 0 ? "user" : "assistant";
    if (message.role !== expected) continue;
    // The server's own rules (length, invisible-only text): one bad message must not block every turn after it.
    const parsed = chatMessageSchema.safeParse(
      message.role === "assistant"
        ? { role: "assistant", content: message.content, ...(message.sig ? { sig: message.sig } : {}) }
        : { role: "user", content: message.content },
    );
    if (parsed.success) history.push(parsed.data);
    // An unusable reply takes its question with it, so every question stays paired with its own answer.
    else if (message.role === "assistant") history.pop();
  }
  if (history.at(-1)?.role === "user") history.pop();
  return history;
}

/**
 * The history sent with a new message: alternating, starting with the person, within the server's
 * 100-message limit. Unsigned replies are still sent (the server drops them from what Claude sees),
 * but they must be non-empty, and so must everything else.
 */
export function historyFor(messages: readonly UiMessage[], text: string): ChatMessage[] {
  const history = pairedHistory(messages);
  history.push({ role: "user", content: text });
  const recent = history.slice(-(MAX_MESSAGES - 1)); // an odd count, so it can start with the person
  return recent[0]?.role === "assistant" ? recent.slice(1) : recent;
}

/**
 * The conversation for the きもちメモ (03 §4): the same history, ending with Hidamari's last reply, within
 * the server's 100-message limit and starting with the person.
 */
export function wrapUpHistory(messages: readonly UiMessage[]): ChatMessage[] {
  const recent = pairedHistory(messages).slice(-MAX_MESSAGES);
  return recent[0]?.role === "assistant" ? recent.slice(1) : recent;
}
