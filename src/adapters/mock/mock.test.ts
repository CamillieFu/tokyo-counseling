import { describe, expect, it } from "vitest";
import { chunk, createMockChatModel, MockUpstreamError } from "@/adapters/mock/mock-chat-model";
import { createMockSafetyClassifier } from "@/adapters/mock/mock-safety-classifier";
import type { ChatModelEvent, ChatModelInput } from "@/ports/chat-model";

const input = (content: string, extra: Partial<ChatModelInput> = {}): ChatModelInput => ({
  mode: "anonymous",
  flags: [],
  language: "ja",
  screenLocale: "ja",
  messages: [{ role: "user", content }],
  signal: new AbortController().signal,
  budget: { priority: "new", conversationId: "c1", networkKey: null },
  ...extra,
});

async function collect(stream: AsyncIterable<ChatModelEvent>): Promise<ChatModelEvent[]> {
  const events: ChatModelEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

const textOf = (events: ChatModelEvent[]) =>
  events.map((event) => (event.type === "text" ? event.delta : "")).join("");

describe("mock chat model", () => {
  const model = createMockChatModel({ delayMs: 0 });

  it("streams a reply in pieces and ends the turn", async () => {
    const events = await collect(model.stream(input("最近ちょっと眠れなくて")));
    expect(events.filter((event) => event.type === "text").length).toBeGreaterThan(1);
    expect(events.at(-1)).toEqual({ type: "stop", reason: "end_turn" });
  });

  it("is deterministic, replies in the requested language, and never writes a phone number", async () => {
    const crisisEn = input("hello", { language: "en", screenLocale: "en", flags: ["self_harm"] });
    const a = textOf(await collect(model.stream(crisisEn)));
    expect(textOf(await collect(model.stream(crisisEn)))).toBe(a);
    expect(a).toMatch(/Talk to someone/);
    expect(a).not.toMatch(/[0-9]{3}/);
  });

  it("names the support button as the person's screen shows it, whatever language the reply is in", async () => {
    const englishOnJapaneseScreen = input("hello", {
      language: "en",
      screenLocale: "ja",
      flags: ["self_harm"],
    });
    expect(textOf(await collect(model.stream(englishOnJapaneseScreen)))).toContain(
      "「話せる場所」 (“Talk to someone”)",
    );
    const japaneseOnEnglishScreen = input("x", { language: "ja", screenLocale: "en", flags: ["self_harm"] });
    expect(textOf(await collect(model.stream(japaneseOnEnglishScreen)))).toContain("「Talk to someone」");
  });

  it("has a gentle teen reply that doesn't presume what happened", async () => {
    const text = textOf(await collect(model.stream(input("中2だけど宿題だるい", { mode: "teen" }))));
    expect(text).toContain("もう少し聞かせて");
    expect(text).not.toMatch(/せいじゃない|どんなことがあった/);
  });

  it.each([["[mock:refusal]", [{ type: "stop", reason: "refusal" }]]])(
    "%s ends with a refusal and no text",
    async (trigger, expected) => {
      expect(await collect(model.stream(input(trigger)))).toEqual(expected);
    },
  );

  it("[mock:max_tokens] cuts the reply off after a few pieces", async () => {
    const events = await collect(model.stream(input("x [mock:max_tokens]")));
    expect(events.at(-1)).toEqual({ type: "stop", reason: "max_tokens" });
    expect(events.filter((event) => event.type === "text")).toHaveLength(3);
  });

  it("[mock:error] fails after the first piece, like a broken upstream", async () => {
    await expect(collect(model.stream(input("x [mock:error]")))).rejects.toBeInstanceOf(MockUpstreamError);
  });

  it("stops when the person disconnects", async () => {
    const controller = new AbortController();
    const slow = createMockChatModel({ delayMs: 50 });
    const pending = collect(slow.stream(input("x", { signal: controller.signal })));
    controller.abort(new Error("gone"));
    await expect(pending).rejects.toThrow("gone");
  });

  it("varies its everyday reply with the message, in both languages", async () => {
    const replies = new Set<string>();
    for (const [content, language] of [
      ["a", "ja"],
      ["ab", "ja"],
      ["abc", "en"],
    ] as const) {
      replies.add(textOf(await collect(model.stream(input(content, { language })))));
    }
    expect(replies.size).toBe(3);
  });

  it("refuses to start a reply for a request that was already cancelled", async () => {
    const controller = new AbortController();
    controller.abort(new Error("already gone"));
    const paced = createMockChatModel({ delayMs: 5 });
    await expect(collect(paced.stream(input("x", { signal: controller.signal })))).rejects.toThrow(
      "already gone",
    );
    await expect(collect(paced.stream(input("x", { messages: [] })))).resolves.toContainEqual({
      type: "stop",
      reason: "end_turn",
    });
  });

  it("chunks by character, so emoji and kanji are never split", () => {
    expect(chunk("😢😢😢😢😢", 4)).toEqual(["😢😢😢😢", "😢"]);
  });
});

describe("mock safety classifier", () => {
  const classifier = createMockSafetyClassifier();
  const classify = (content: string, signal = new AbortController().signal) =>
    classifier.classify({
      messages: [{ role: "user", content }],
      signal,
      budget: { priority: "new", conversationId: "c1", networkKey: null },
    });

  it("catches indirect wording the rules leave to the classifier", async () => {
    await expect(classify("私なんていなくなった方がいいのかも")).resolves.toEqual({
      kind: "ok",
      categories: ["self_harm"],
      minorLikely: false,
    });
    await expect(classify("今日は寒いね")).resolves.toEqual({
      kind: "ok",
      categories: [],
      minorLikely: false,
    });
  });

  it("returns nothing when there's no user message to read", async () => {
    await expect(
      classifier.classify({
        messages: [{ role: "assistant", content: "…" }],
        signal: new AbortController().signal,
        budget: { priority: "new", conversationId: "c1", networkKey: null },
      }),
    ).resolves.toEqual({ kind: "ok", categories: [], minorLikely: false });
  });

  it("supports refusal, minor and timeout triggers", async () => {
    await expect(classify("[mock:classifier-refusal]")).resolves.toEqual({ kind: "refused" });
    await expect(classify("[mock:classifier-minor]")).resolves.toMatchObject({ minorLikely: true });
    const controller = new AbortController();
    const pending = classify("[mock:classifier-timeout]", controller.signal);
    controller.abort();
    await expect(pending).resolves.toEqual({ kind: "failed" });
  });
});
