import type { ModelMessage } from "@/core/chat/turn";
import type { CallBudget } from "@/ports/chat-model";

/** How many recent messages the classifier sees, to catch indirect wording across turns (06 §5). */
export const CLASSIFIER_CONTEXT_MESSAGES = 6;

/** The classifier's hard budget: past it, the turn carries on with the server rules alone (06 §5). */
export const CLASSIFIER_TIMEOUT_MS = 2_000;

/**
 * - `ok`: raw category names as returned; the caller keeps only known ones (an unknown is ignored).
 * - `refused`: a safety signal in itself, handled as `self_harm` (06 §5).
 * - `failed`: timeout, error or invalid output; rules only for this turn, never a user-visible error.
 */
export type ClassifierResult =
  | { kind: "ok"; categories: readonly string[]; minorLikely: boolean }
  | { kind: "refused" }
  | { kind: "failed" };

/** The parallel safety classifier (03 §4 step 7). Must not throw; failures are returned as `failed`. */
export interface SafetyClassifier {
  classify(input: {
    messages: readonly ModelMessage[];
    signal: AbortSignal;
    budget: CallBudget;
  }): Promise<ClassifierResult>;
}
