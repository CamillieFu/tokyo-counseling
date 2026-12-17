import type { Conversation, SupportState, UiMessage } from "@/ui/chat/conversation";

// The conversation lives in this tab's sessionStorage and is wiped after 30 minutes idle (01 §8),
// leaving only the contacts if the card was shown (FR5). Storage calls are guarded: private modes throw.

export const IDLE_LIMIT_MS = 30 * 60 * 1000;
/** The gentle "keep going?" warning appears this long before the wipe (FR5). */
export const IDLE_WARNING_MS = 60 * 1000;

const KEY = "hidamari:conversation:v1";

type Kept = Pick<Conversation, "messages" | "state" | "mode" | "support">;
type Stored = { v: 1; conversation: Kept; lastActivity: number } | { v: 1; supportOnly: SupportState };

export type Restored =
  | { kind: "empty" }
  | { kind: "conversation"; conversation: Kept; lastActivity: number }
  /** The idle wipe cleared the chat, but the card had been shown: keep the contacts, nothing else. */
  | { kind: "supportOnly"; support: SupportState };

export type IdlePhase = "active" | "warning" | "expired";

export function idlePhase(lastActivity: number, now: number): IdlePhase {
  const idle = now - lastActivity;
  if (idle >= IDLE_LIMIT_MS) return "expired";
  if (idle >= IDLE_LIMIT_MS - IDLE_WARNING_MS) return "warning";
  return "active";
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function isSupport(value: unknown): value is SupportState {
  const support = value as {
    show?: unknown;
    resourceIds?: unknown;
    forSomeoneElse?: unknown;
    gentle?: unknown;
  } | null;
  return (
    typeof support?.show === "boolean" &&
    isStrings(support.resourceIds) &&
    (support.forSomeoneElse === undefined || support.forSomeoneElse === true) &&
    (support.gentle === undefined || support.gentle === true)
  );
}

function isMessage(value: unknown): value is UiMessage {
  const message = value as Partial<UiMessage> | null;
  return (
    (message?.role === "user" || message?.role === "assistant") &&
    typeof message.content === "string" &&
    (message.sig === undefined || typeof message.sig === "string")
  );
}

function parse(raw: string | null): Stored | undefined {
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw) as {
      v?: unknown;
      supportOnly?: unknown;
      lastActivity?: unknown;
      conversation?: Partial<Record<keyof Kept, unknown>>;
    } | null;
    if (value?.v !== 1) return undefined;
    if ("supportOnly" in value) {
      return isSupport(value.supportOnly) ? { v: 1, supportOnly: value.supportOnly } : undefined;
    }
    const kept = value.conversation;
    if (
      typeof value.lastActivity !== "number" ||
      !Array.isArray(kept?.messages) ||
      !kept.messages.every(isMessage) ||
      !isSupport(kept.support) ||
      (kept.mode !== "anonymous" && kept.mode !== "teen" && kept.mode !== "signed_in") ||
      (kept.state !== undefined && typeof kept.state !== "string")
    ) {
      return undefined;
    }
    return {
      v: 1,
      lastActivity: value.lastActivity,
      conversation: {
        messages: kept.messages as UiMessage[],
        ...(typeof kept.state === "string" ? { state: kept.state } : {}),
        mode: kept.mode,
        support: kept.support,
      },
    };
  } catch {
    return undefined;
  }
}

function read(storage: Storage | undefined): string | null {
  try {
    return storage?.getItem(KEY) ?? null;
  } catch {
    return null;
  }
}

function write(storage: Storage | undefined, value: Stored): void {
  try {
    storage?.setItem(KEY, JSON.stringify(value));
  } catch {
    // Private mode or a full quota: the chat still works, it just won't survive a reload.
  }
}

export function clearSession(storage: Storage | undefined): void {
  try {
    storage?.removeItem(KEY);
  } catch {
    // Nothing to clear, or storage is unavailable.
  }
}

/** Saves the conversation; a conversation that hasn't started saves nothing. */
export function saveConversation(
  storage: Storage | undefined,
  conversation: Conversation,
  now: number,
): void {
  if (conversation.messages.length === 0 && !conversation.support.show) return clearSession(storage);
  const { messages, state, mode, support } = conversation;
  write(storage, { v: 1, conversation: { messages, state, mode, support }, lastActivity: now });
}

/** After the idle wipe: either nothing, or only the support contacts if the card had been shown. */
export function wipeConversation(storage: Storage | undefined, support: SupportState): Restored {
  if (!support.show) {
    clearSession(storage);
    return { kind: "empty" };
  }
  write(storage, { v: 1, supportOnly: support });
  return { kind: "supportOnly", support };
}

/** What to show when the page loads, applying the idle wipe to anything left from before. */
export function restoreSession(storage: Storage | undefined, now: number): Restored {
  const stored = parse(read(storage));
  if (!stored) {
    clearSession(storage);
    return { kind: "empty" };
  }
  if ("supportOnly" in stored) return { kind: "supportOnly", support: stored.supportOnly };
  if (idlePhase(stored.lastActivity, now) === "expired")
    return wipeConversation(storage, stored.conversation.support);
  return { kind: "conversation", conversation: stored.conversation, lastActivity: stored.lastActivity };
}

/**
 * Records that the person is still here (reading, typing) without a new message, so a reload after a
 * long read doesn't wipe a conversation the open tab treated as active.
 */
export function touchSession(storage: Storage | undefined, now: number): void {
  const stored = parse(read(storage));
  if (stored && !("supportOnly" in stored)) write(storage, { ...stored, lastActivity: now });
}
