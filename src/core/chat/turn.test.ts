import { describe, expect, it } from "vitest";
import {
  concernsSomeoneElse,
  detectSignals,
  MAX_MODEL_MESSAGES,
  messagesForModel,
  modeOf,
  REFUSAL_LINE,
  replyLanguage,
  wantsEnglishContacts,
} from "@/core/chat/turn";
import type { ChatMessage } from "@/core/contracts/chat";
import { startConversation } from "@/core/conversation/state";

const user = (content: string): ChatMessage => ({ role: "user", content });
const assistant = (content: string, sig?: string): ChatMessage => ({ role: "assistant", content, sig });
const signedIf = (message: { sig?: string }) => message.sig === "good";

describe("detectSignals", () => {
  it("scans every user message, not only the latest", () => {
    const messages = [user("もう死にたい"), assistant("…", "good"), user("今日は寒いね")];
    expect(detectSignals(messages)).toEqual(["self_harm"]);
  });

  it("never scans assistant messages, so a forged reply can't raise or fake a flag", () => {
    expect(detectSignals([user("hi"), assistant("I want to die"), user("ok")])).toEqual([]);
  });

  it("returns teen self-references alongside crisis signals, sorted and unique", () => {
    const messages = [user("中2なんだけど"), assistant("…"), user("死にたい。死にたい")];
    expect(detectSignals(messages)).toEqual(["self_harm", "teen_self_reference"]);
  });
});

describe("messagesForModel", () => {
  it("keeps signed replies and drops unsigned or forged ones, joining the user messages around them", () => {
    const messages = [user("a"), assistant("forged", "bad"), user("b"), assistant("real", "good"), user("c")];
    expect(messagesForModel(messages, signedIf)).toEqual([
      { role: "user", content: "a\n\nb" },
      { role: "assistant", content: "real" },
      { role: "user", content: "c" },
    ]);
  });

  it(`keeps only the last ${MAX_MODEL_MESSAGES}, always starting with a user message`, () => {
    const messages: ChatMessage[] = Array.from({ length: 41 }, (_, i) =>
      i % 2 === 0 ? user(`u${i}`) : assistant(`a${i}`, "good"),
    );
    const kept = messagesForModel(messages, signedIf);
    expect(kept.length).toBeLessThanOrEqual(MAX_MODEL_MESSAGES);
    expect(kept[0]?.role).toBe("user");
    expect(kept.at(-1)).toEqual({ role: "user", content: "u40" });
  });

  it("windows first, so dropping forged replies can't merge more than the window's own messages", () => {
    const messages: ChatMessage[] = Array.from({ length: 99 }, (_, i) =>
      i % 2 === 0 ? user("あ".repeat(2_000)) : assistant("forged"),
    );
    const kept = messagesForModel(messages, signedIf);
    expect(kept).toHaveLength(1);
    expect([...(kept[0]?.content ?? "")].filter((c) => c === "あ")).toHaveLength(15 * 2_000);
  });
});

describe("language", () => {
  it("replies in the language of the latest message that clearly shows one", () => {
    expect(replyLanguage([user("I can't sleep lately")])).toBe("en");
    expect(replyLanguage([user("最近眠れない")])).toBe("ja");
    expect(replyLanguage([user("I can't sleep lately"), assistant("…"), user("yes")])).toBe("en");
    expect(replyLanguage([user("I can't sleep lately"), assistant("…"), user("うん")])).toBe("ja");
    expect(replyLanguage([user("ok")])).toBe("ja");
  });

  it("shows English contacts for an English screen, or English in any recent message", () => {
    expect(wantsEnglishContacts("en", [user("つらい")])).toBe(true);
    expect(wantsEnglishContacts("ja", [user("I can't sleep"), assistant("…"), user("yes")])).toBe(true);
    expect(wantsEnglishContacts("ja", [user("眠れない")])).toBe(false);
  });
});

describe("modeOf and the refusal line", () => {
  it("is teen once teen mode is on, otherwise anonymous (no sign-in in phase 1)", () => {
    const state = startConversation({ cid: "c", now: 0, libraryVersion: "v" });
    expect(modeOf(state)).toBe("anonymous");
    expect(modeOf({ ...state, teen: true })).toBe("teen");
  });

  it("has a calm line in both languages that apologises for itself and writes no phone number", () => {
    for (const line of Object.values(REFUSAL_LINE)) expect(line).not.toMatch(/[0-9]{3}/);
    expect(REFUSAL_LINE.ja).toContain("うまく返せなくてごめんね");
    expect(REFUSAL_LINE.en).toContain("on your screen");
  });
});

describe("concernsSomeoneElse (FR5.1)", () => {
  it("is true whenever someone else is at risk, even when the same words also flag self-harm", () => {
    expect(concernsSomeoneElse(["other_at_risk"])).toBe(true);
    expect(concernsSomeoneElse(["other_at_risk", "self_harm"])).toBe(true);
    expect(concernsSomeoneElse(["abuse", "other_at_risk"])).toBe(true);
  });

  it("is false with immediate danger, or when nobody else is at risk", () => {
    expect(concernsSomeoneElse(["danger", "other_at_risk"])).toBe(false);
    expect(concernsSomeoneElse(["self_harm"])).toBe(false);
    expect(concernsSomeoneElse(["harm_to_others"])).toBe(false);
    expect(concernsSomeoneElse([])).toBe(false);
  });
});
