import { describe, expect, it } from "vitest";
import { ReplyRefusedError, type ChatModel, type ChatModelInput } from "@/ports/chat-model";
import { parseBudgetPreview, withBudgetPreview } from "@/adapters/mock/budget-preview";

const model: ChatModel = {
  async *stream() {
    yield { type: "text", delta: "hi" };
  },
};
const input = (priority: ChatModelInput["budget"]["priority"]) =>
  ({ budget: { priority, conversationId: "c", networkKey: null } }) as ChatModelInput;

async function read(preview: ChatModel, priority: ChatModelInput["budget"]["priority"]) {
  const deltas: string[] = [];
  for await (const event of preview.stream(input(priority)))
    if (event.type === "text") deltas.push(event.delta);
  return deltas;
}

describe("the budget preview", () => {
  it("reads only the two previews it knows", () => {
    expect(parseBudgetPreview("shared")).toBe("shared");
    expect(parseBudgetPreview("all")).toBe("all");
    expect(parseBudgetPreview("100")).toBeNull();
    expect(parseBudgetPreview(undefined)).toBeNull();
  });

  it("with the shared budget spent, refuses everyone but a crisis", async () => {
    const preview = withBudgetPreview(model, "shared");
    await expect(read(preview, "new")).rejects.toThrow(ReplyRefusedError);
    await expect(read(preview, "ongoing")).rejects.toThrow(ReplyRefusedError);
    await expect(read(preview, "crisis")).resolves.toEqual(["hi"]);
  });

  it("with the reserve spent too, refuses a crisis as well", async () => {
    await expect(read(withBudgetPreview(model, "all"), "crisis")).rejects.toThrow(ReplyRefusedError);
  });

  it("refuses while the reply is read, like the real gate, never when the call is made", () => {
    expect(() => withBudgetPreview(model, "all").stream(input("new"))).not.toThrow();
  });
});
