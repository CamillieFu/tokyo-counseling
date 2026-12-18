import { ReplyRefusedError, type ChatModel } from "@/ports/chat-model";

// Local only (HIDAMARI_BUDGET_PREVIEW, refused elsewhere by the environment guard): see the resting
// screens without spending anything. The refusal is the one the real spending gate raises, so the
// rest of the path is the real one.

export const BUDGET_PREVIEWS = ["shared", "all"] as const;
export type BudgetPreview = (typeof BUDGET_PREVIEWS)[number];

export function parseBudgetPreview(value: string | undefined): BudgetPreview | null {
  return BUDGET_PREVIEWS.find((preview) => preview === value) ?? null;
}

/**
 * `shared`: the day's shared budget is spent, so only a crisis conversation gets a reply (from its
 * reserve). `all`: the crisis reserve is spent too.
 */
export function withBudgetPreview(model: ChatModel, preview: BudgetPreview): ChatModel {
  return {
    stream(input) {
      if (preview !== "all" && input.budget.priority === "crisis") return model.stream(input);
      // Refused while the reply is read, as the real gate does, not when the call is made.
      return (async function* refused(): AsyncGenerator<never> {
        throw new ReplyRefusedError("budget");
      })();
    },
  };
}
