import { describe, expect, it } from "vitest";
import { ReplyRefusedError, type ChatModel, type ChatModelInput } from "@/ports/chat-model";
import { admissionFor } from "@/core/spend/budget";
import { parseBudgetPreview, SPENT, withBudgetPreview } from "@/adapters/mock/budget-preview";

const model: ChatModel = {
  async *stream() {
    yield { type: "text", delta: "hi" };
  },
};
const input = { budget: { priority: "crisis", conversationId: "c", networkKey: null } } as ChatModelInput;

async function read(preview: ChatModel) {
  const deltas: string[] = [];
  for await (const event of preview.stream(input)) if (event.type === "text") deltas.push(event.delta);
  return deltas;
}

describe("the budget preview", () => {
  it("reads only the two previews it knows", () => {
    expect(parseBudgetPreview("shared")).toBe("shared");
    expect(parseBudgetPreview("all")).toBe("all");
    expect(parseBudgetPreview("true")).toBeNull();
    expect(parseBudgetPreview(undefined)).toBeNull();
  });

  it("reports the day's budget spent, so the real admission check rests everyone but a crisis", () => {
    expect(admissionFor(SPENT.shareUsedToday(), "new")).toBe("rest");
    expect(admissionFor(SPENT.shareUsedToday(), "ongoing")).toBe("rest");
    expect(admissionFor(SPENT.shareUsedToday(), "crisis")).not.toBe("rest");
  });

  it("with only the shared budget spent, still answers a crisis", async () => {
    await expect(read(withBudgetPreview(model, "shared"))).resolves.toEqual(["hi"]);
  });

  it("with the reserve spent too, refuses while the reply is read, like the real gate", async () => {
    const preview = withBudgetPreview(model, "all");
    expect(() => preview.stream(input)).not.toThrow();
    await expect(read(preview)).rejects.toThrow(ReplyRefusedError);
  });
});
