import type { ModelMessage } from "@/core/chat/turn";
import type { CallBudget } from "@/ports/chat-model";

export interface KimochiMemoInput {
  /** Already trimmed and signature-checked (`messagesForModel`). */
  messages: readonly ModelMessage[];
  /** The memo's language: the person's recent messages decide it (FR2). */
  language: "ja" | "en";
  signal: AbortSignal;
  budget: CallBudget;
}

/**
 * `refused`: the model declined (treated like a reply refusal: no memo, never a raw error).
 * `out_of_budget`: the day's AI budget can't pay for it (06 §8). `busy`: the instance's rate or
 * concurrency limits are full; try again shortly. `failed`: anything else.
 */
export type KimochiMemoResult =
  | { kind: "ok"; kimochiMemo: string }
  | { kind: "refused" }
  | { kind: "out_of_budget" }
  | { kind: "busy" }
  | { kind: "failed" };

/** Writes the teen's きもちメモ at the end of a conversation (FR13.6): Claude, or a scripted mock locally. */
export interface WrapUpModel {
  kimochiMemo(input: KimochiMemoInput): Promise<KimochiMemoResult>;
}
