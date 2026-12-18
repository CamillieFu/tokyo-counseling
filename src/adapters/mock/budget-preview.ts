import { ReplyRefusedError, type ChatModel } from "@/ports/chat-model";
import type { SpendStatus } from "@/ports/spend-status";

// Local only (HIDAMARI_BUDGET_PREVIEW, refused elsewhere by the environment guard): see the resting
// screens without spending anything, through the same paths a spent budget takes.

export const BUDGET_PREVIEWS = ["shared", "all"] as const;
export type BudgetPreview = (typeof BUDGET_PREVIEWS)[number];

export function parseBudgetPreview(value: string | undefined): BudgetPreview | null {
  return BUDGET_PREVIEWS.find((preview) => preview === value) ?? null;
}

/** The day's budget, all used: everyone but a crisis rests at the admission check. */
export const SPENT: SpendStatus = { shareUsedToday: () => 1 };

/**
 * `shared`: the model is untouched, so a crisis is answered from the reserve. `all`: the reserve is
 * spent too, so the reply is refused while it's read, as the real gate refuses it.
 */
export function withBudgetPreview(model: ChatModel, preview: BudgetPreview): ChatModel {
  if (preview === "shared") return model;
  return {
    stream: () =>
      (async function* refused(): AsyncGenerator<never> {
        throw new ReplyRefusedError("budget");
      })(),
  };
}
