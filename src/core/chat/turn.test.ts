import { describe, expect, it } from "vitest";
import { detectSignals, MAX_MODEL_MESSAGES, messagesForModel, modeOf, REFUSAL_LINE } from "@/core/chat/turn";
import type { ChatMessage } from "@/core/contracts/chat";
import { startConversation } from "@/core/conversation/state";

const user = (content: string): ChatMessage => ({ role: "user", content });
const assistant = (content: string, sig?: string): ChatMessage => ({ role: "assistant", content, sig });
const signedIf = (message: { sig?: string }) => message.sig === "good";

describe("detectSignals", () => {
  it("scans every user message, not only the latest", () => {
    const messages = [user("もう消えたい"), assistant("…", "good"), user("今日は寒いね")];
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
});

describe("modeOf and the refusal line", () => {
  it("is teen once teen mode is on, otherwise anonymous (no sign-in in phase 1)", () => {
    const state = startConversation({ cid: "c", now: 0, libraryVersion: "v" });
    expect(modeOf(state)).toBe("anonymous");
    expect(modeOf({ ...state, teen: true })).toBe("teen");
  });

  it("has a calm line in both languages that writes no phone number", () => {
    for (const line of Object.values(REFUSAL_LINE)) expect(line).not.toMatch(/[0-9]{3}/);
  });
});
