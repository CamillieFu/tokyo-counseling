import type { ModelMessage } from "@/core/chat/turn";
import type { ConversationMode } from "@/core/contracts/chat";
import type { CrisisCategory } from "@/core/safety/rules";
import type { Priority } from "@/core/spend/budget";

/** Who a model call is for, so the spending gate can let a crisis conversation use its reserve (06 §8). */
export interface CallBudget {
  priority: Priority;
  conversationId: string;
  /** The hashed network key, so the reserve's cap can't be reset by starting a new conversation. */
  networkKey: string | null;
}

/**
 * The spending gate refused the reply before it started: `budget` when the day's AI budget can't pay
 * for it (the turn ends calmly, never as a connection error), `busy` when the instance's rate or
 * concurrency limits are full. Either way a crisis reply may still get through where this one didn't.
 */
export class ReplyRefusedError extends Error {
  constructor(readonly reason: "budget" | "busy") {
    super(`The reply was refused by the spending gate (${reason})`);
    this.name = "ReplyRefusedError";
  }
}

/** Everything the reply model needs; the adapter assembles the system prompt from it (06 §7). */
export interface ChatModelInput {
  mode: ConversationMode;
  /** Active flags, for the turn context (which safety behaviours apply now). */
  flags: readonly CrisisCategory[];
  /** The reply's language: the person's recent messages decide it (FR2, `replyLanguage`). */
  language: "ja" | "en";
  /** The screen's language, so the reply names on-screen labels as the person sees them. */
  screenLocale: "ja" | "en";
  /** Already trimmed and signature-checked (`messagesForModel`); ends with a user message. */
  messages: readonly ModelMessage[];
  /** Aborted when the person disconnects, so an abandoned reply stops costing money (03 §4 step 8). */
  signal: AbortSignal;
  budget: CallBudget;
}

/**
 * How the reply ended. Only `end_turn` gets a signature: a reply cut off by `max_tokens` or a refusal
 * is never sent back to the model (06 §3).
 */
export type StopReason = "end_turn" | "max_tokens" | "refusal";

export type ChatModelEvent = { type: "text"; delta: string } | { type: "stop"; reason: StopReason };

/** The reply model (05 §5): Claude in production, a scripted mock locally. Throws on upstream failure. */
export interface ChatModel {
  stream(input: ChatModelInput): AsyncIterable<ChatModelEvent>;
}
