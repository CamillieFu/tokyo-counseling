import { describe, expect, it } from "vitest";
import type { ChatEvent } from "@/core/contracts/chat";
import {
  EMPTY_CONVERSATION,
  historyFor,
  mergeSupport,
  reduce,
  type Action,
  type Conversation,
  type UiMessage,
} from "@/ui/chat/conversation";

const run = (actions: Action[], from: Conversation = EMPTY_CONVERSATION) => actions.reduce(reduce, from);
const event = (e: ChatEvent): Action => ({ type: "event", event: e });
const meta = (show = false, resourceIds: string[] = []): Action =>
  event({ type: "meta", mode: "anonymous", support: { show, resourceIds }, state: "t1" });

describe("a turn on screen", () => {
  it("shows the person's message, streams the reply in, and signs it when done", () => {
    const after = run([
      { type: "send", text: "眠れない" },
      meta(),
      event({ type: "text", delta: "そうなんだ、" }),
      event({ type: "text", delta: "しんどいね。" }),
      event({ type: "done", sig: "k1.s", state: "t2" }),
    ]);
    expect(after.messages).toEqual([
      { role: "user", content: "眠れない" },
      { role: "assistant", content: "そうなんだ、しんどいね。", sig: "k1.s" },
    ]);
    expect(after).toMatchObject({ status: "idle", state: "t2", draft: "" });
  });

  it("moves from sending to streaming as soon as the first event arrives", () => {
    expect(run([{ type: "send", text: "x" }]).status).toBe("sending");
    expect(run([{ type: "send", text: "x" }, meta()]).status).toBe("streaming");
  });

  it("marks a reply that was cut off, without a signature", () => {
    const after = run([
      { type: "send", text: "x" },
      meta(),
      event({ type: "text", delta: "a" }),
      event({ type: "done", cutOff: true, state: "t" }),
    ]);
    expect(after.messages.at(-1)).toEqual({ role: "assistant", content: "a", cutOff: true });
  });
});

describe("support", () => {
  it("shows the card from the first event, and a later support event adds to it", () => {
    const after = run([
      { type: "send", text: "x" },
      meta(true, ["emergency-119", "police-110"]),
      event({
        type: "support",
        resourceIds: ["emergency-119", "police-110", "yorisoi"],
        mode: "teen",
        state: "t3",
      }),
    ]);
    expect(after.support).toEqual({ show: true, resourceIds: ["emergency-119", "police-110", "yorisoi"] });
    expect(after).toMatchObject({ mode: "teen", state: "t3" });
  });

  it("never hides the card or drops a contact, whatever a later event says", () => {
    expect(mergeSupport({ show: true, resourceIds: ["a", "b"] }, { show: false, resourceIds: [] })).toEqual({
      show: true,
      resourceIds: ["a", "b"],
    });
    expect(
      mergeSupport({ show: true, resourceIds: ["a", "old"] }, { show: true, resourceIds: ["b", "a"] }),
    ).toEqual({
      show: true,
      resourceIds: ["b", "a", "old"],
    });
  });
});

describe("calm failures (FR9)", () => {
  it("puts unanswered text back in the box when the request fails, with the code and any card", () => {
    const after = run([
      { type: "send", text: "もう消えたい" },
      {
        type: "failed",
        code: "rate_limited",
        support: { show: true, resourceIds: ["emergency-119"] },
        state: "t9",
      },
    ]);
    expect(after.messages).toEqual([]);
    expect(after).toMatchObject({
      draft: "もう消えたい",
      error: "rate_limited",
      status: "idle",
      state: "t9",
      support: { show: true, resourceIds: ["emergency-119"] },
    });
  });

  it("keeps a reply that broke mid-way on screen, unsigned", () => {
    const after = run([
      { type: "send", text: "x" },
      meta(),
      event({ type: "text", delta: "途中まで" }),
      event({ type: "error", code: "upstream_unavailable" }),
    ]);
    expect(after.messages.at(-1)).toEqual({ role: "assistant", content: "途中まで" });
    expect(after).toMatchObject({ error: "upstream_unavailable", status: "idle", draft: "" });
  });

  it("puts the text back when the stream broke before any reply", () => {
    const after = run([
      { type: "send", text: "x" },
      meta(),
      event({ type: "error", code: "upstream_unavailable" }),
    ]);
    expect(after).toMatchObject({ messages: [], draft: "x", error: "upstream_unavailable" });
  });

  it("clears the error on the next send", () => {
    const failed = run([
      { type: "send", text: "x" },
      { type: "failed", code: "offline" },
    ]);
    expect(reduce(failed, { type: "send", text: "x" }).error).toBeUndefined();
  });
});

describe("edge cases", () => {
  it("ignores reply text and endings that arrive with no reply open", () => {
    const quiet = run([event({ type: "text", delta: "x" }), event({ type: "done", state: "t" })]);
    expect(quiet.messages).toEqual([]);
  });

  it("keeps the mode, token and card when a failure carries none", () => {
    const before = run([{ type: "send", text: "a" }, meta(true, ["x"])]);
    const after = reduce(before, { type: "failed", code: "offline" });
    expect(after).toMatchObject({ state: "t1", support: { show: true, resourceIds: ["x"] }, draft: "a" });
  });

  it("keeps the current mode when a support event doesn't change it", () => {
    const after = run([
      { type: "send", text: "a" },
      meta(),
      event({ type: "support", resourceIds: ["x"], state: "t2" }),
    ]);
    expect(after.mode).toBe("anonymous");
  });

  it("keeps the draft when a failure finds no unanswered message to restore", () => {
    const after = reduce({ ...EMPTY_CONVERSATION, draft: "typing" }, { type: "failed", code: "offline" });
    expect(after.draft).toBe("typing");
  });
});

describe("start over, drafts and restoring", () => {
  it("start over clears everything, including the card (a new conversation)", () => {
    const after = run([{ type: "send", text: "x" }, meta(true, ["a"]), { type: "reset" }]);
    expect(after).toEqual(EMPTY_CONVERSATION);
  });

  it("keeps what's being typed", () => {
    expect(run([{ type: "draft", text: "あい" }]).draft).toBe("あい");
  });

  it("restores a saved conversation, dropping a reply that never got any text", () => {
    const messages: UiMessage[] = [
      { role: "user", content: "a" },
      { role: "assistant", content: "" },
    ];
    const after = reduce(EMPTY_CONVERSATION, {
      type: "restore",
      conversation: { messages, state: "t", mode: "teen", support: { show: true, resourceIds: ["x"] } },
    });
    expect(after).toMatchObject({ messages: [{ role: "user", content: "a" }], mode: "teen", status: "idle" });
  });
});

describe("historyFor", () => {
  const u = (content: string): UiMessage => ({ role: "user", content });
  const a = (content: string, sig?: string): UiMessage => ({
    role: "assistant",
    content,
    ...(sig ? { sig } : {}),
  });

  it("sends the history with signatures and the new message last", () => {
    expect(historyFor([u("a"), a("b", "s1")], "c")).toEqual([
      { role: "user", content: "a" },
      { role: "assistant", content: "b", sig: "s1" },
      { role: "user", content: "c" },
    ]);
  });

  it("keeps the history alternating when a reply never arrived", () => {
    expect(historyFor([u("a"), a(""), u("b"), a("c")], "d")).toEqual([
      { role: "user", content: "a" },
      { role: "assistant", content: "c" },
      { role: "user", content: "d" },
    ]);
    expect(historyFor([u("a")], "b")).toEqual([{ role: "user", content: "b" }]);
  });

  it("drops a leading reply left by the limit, so the history starts with the person", () => {
    const even = Array.from({ length: 100 }, (_, i) => (i % 2 === 0 ? u(`u${i}`) : a(`a${i}`)));
    const history = historyFor(even, "new");
    expect(history[0]?.role).toBe("user");
    expect(history.length % 2).toBe(1);
  });

  it("stays within the server's 100-message limit, starting with the person", () => {
    const long = Array.from({ length: 150 }, (_, i) => (i % 2 === 0 ? u(`u${i}`) : a(`a${i}`)));
    const history = historyFor(long, "new");
    expect(history.length).toBeLessThanOrEqual(100);
    expect(history[0]?.role).toBe("user");
    expect(history.at(-1)).toEqual({ role: "user", content: "new" });
  });
});
