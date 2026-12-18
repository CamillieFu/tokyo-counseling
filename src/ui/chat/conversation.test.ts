import { describe, expect, it } from "vitest";
import type { ChatEvent } from "@/core/contracts/chat";
import {
  noticeInChat,
  EMPTY_CONVERSATION,
  bannerLines,
  historyFor,
  isResting,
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

describe("the gentle card (FR5)", () => {
  const gentleMeta = event({
    type: "meta",
    mode: "anonymous",
    support: { show: true, resourceIds: ["yorisoi", "emergency-119"], gentle: true },
    state: "t",
  });

  it("shows the gentle card when the server says so", () => {
    expect(run([{ type: "send", text: "消えたい" }, gentleMeta]).support.gentle).toBe(true);
  });

  it("drops it the moment the stream sends the urgent card (a stronger message)", () => {
    const gentle = run([{ type: "send", text: "消えたい" }, gentleMeta]);
    const urgent = reduce(
      gentle,
      event({ type: "support", resourceIds: ["emergency-119", "yorisoi"], state: "t2" }),
    );
    expect(urgent.support.gentle).toBeUndefined();
    expect(urgent.support.resourceIds[0]).toBe("emergency-119");
  });

  it("drops it when an error response brings the card without it, so 119/110 lead again", () => {
    const gentle = run([{ type: "send", text: "消えたい" }, gentleMeta, event({ type: "done", state: "t" })]);
    const failed = reduce(gentle, { type: "send", text: "死にたい…(very long)" });
    const after = reduce(failed, {
      type: "failed",
      code: "too_long",
      support: { show: true, resourceIds: ["emergency-119", "yorisoi"] },
    });
    expect(after.support.gentle).toBeUndefined();
  });

  it("never turns it on from an error response, which may see only the last few messages", () => {
    const urgent = run([
      { type: "send", text: "死にたい" },
      event({
        type: "meta",
        mode: "anonymous",
        support: { show: true, resourceIds: ["emergency-119"] },
        state: "t",
      }),
      event({ type: "done", state: "t" }),
    ]);
    const failed = reduce(urgent, { type: "send", text: "消えたい…(very long)" });
    const after = reduce(failed, {
      type: "failed",
      code: "too_long",
      support: { show: true, resourceIds: ["yorisoi", "emergency-119"], gentle: true },
    });
    expect(after.support.gentle).toBeUndefined();
  });

  it("keeps it when a later event carries no contacts (only a mode change)", () => {
    const after = run([
      { type: "send", text: "x" },
      gentleMeta,
      event({ type: "support", resourceIds: [], mode: "teen", state: "t2" }),
    ]);
    expect(after.support.gentle).toBe(true);
  });
});

describe("for someone else (FR5.1)", () => {
  const helperMeta = event({
    type: "meta",
    mode: "anonymous",
    support: { show: true, resourceIds: ["a"], forSomeoneElse: true },
    state: "t",
  });

  it("turns the two-sided lead off when the stream says so (e.g. immediate danger flagged later)", () => {
    const worried = run([{ type: "send", text: "友達が心配" }, helperMeta]);
    expect(worried.support.forSomeoneElse).toBe(true);
    const danger = reduce(
      worried,
      event({ type: "support", resourceIds: ["emergency-119", "a"], state: "t2" }),
    );
    expect(danger.support).toEqual({ show: true, resourceIds: ["emergency-119", "a"] });
  });

  it("keeps it when a later event carries no contacts (only a mode change)", () => {
    const after = run([
      { type: "send", text: "x" },
      helperMeta,
      event({ type: "support", resourceIds: [], mode: "teen", state: "t2" }),
    ]);
    expect(after.support.forSomeoneElse).toBe(true);
  });

  it("keeps it when an error response (which doesn't carry it) brings the card", () => {
    const worried = run([{ type: "send", text: "x" }, helperMeta, event({ type: "done", state: "t" })]);
    const failed = reduce(worried, { type: "send", text: "y" });
    const after = reduce(failed, {
      type: "failed",
      code: "too_long",
      support: { show: true, resourceIds: ["a"] },
    });
    expect(after.support.forSomeoneElse).toBe(true);
  });
});

describe("calm failures (FR9)", () => {
  it.each([
    ["resting", true],
    ["resting_crisis", true],
    ["upstream_unavailable", false],
    [undefined, false],
  ] as const)("treats %s as resting (no Retry): %s", (code, resting) => {
    expect(isResting(code)).toBe(resting);
  });

  describe("bannerLines", () => {
    const card = { show: true, resourceIds: ["a"] };
    const none = { show: false, resourceIds: [] };
    it.each([
      ["nothing without an error", { error: undefined, draft: "", support: none }, false, []],
      ["the code alone", { error: "rate_limited", draft: "x", support: none }, false, ["rate_limited"]],
      [
        "contacts first when a connection fails with the card showing",
        { error: "upstream_unavailable", draft: "x", support: card },
        false,
        ["unavailableWithSupport"],
      ],
      [
        "a plain connection failure without the card",
        { error: "upstream_unavailable", draft: "x", support: none },
        false,
        ["upstream_unavailable"],
      ],
      [
        "that the message was kept, while resting",
        { error: "resting", draft: "x", support: card },
        true,
        ["resting", "draftKept"],
      ],
      [
        "chat, in crisis, only when a chat contact is shown",
        { error: "resting_crisis", draft: "", support: card },
        true,
        ["resting_crisis", "restingCrisisChat"],
      ],
      [
        "no chat line without a chat contact",
        { error: "resting_crisis", draft: "", support: card },
        false,
        ["resting_crisis"],
      ],
    ] as const)("says %s", (_name, conversation, chatShown, lines) => {
      expect(bannerLines(conversation, chatShown)).toEqual(lines);
    });
  });

  it("shows every contact the stream sends when the budget stops a reply", () => {
    const after = run([
      { type: "send", text: "x" },
      meta(),
      event({ type: "support", resourceIds: ["emergency", "line-24h"], state: "t2" }),
      event({ type: "error", code: "resting" }),
    ]);
    expect(after).toMatchObject({
      error: "resting",
      draft: "x",
      support: { show: true, resourceIds: ["emergency", "line-24h"] },
    });
  });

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

describe("the card and typed text", () => {
  it("doesn't show the card when only teen mode switched on (the server sends no contacts)", () => {
    const after = run([
      { type: "send", text: "宿題だるい" },
      meta(),
      event({ type: "support", resourceIds: [], mode: "teen", state: "t2" }),
    ]);
    expect(after).toMatchObject({ mode: "teen", support: { show: false, resourceIds: [] } });
  });

  it("keeps what was typed while waiting when the send fails, after the unsent text", () => {
    const after = run([
      { type: "send", text: "最初の", fromDraft: true },
      { type: "draft", text: "続き" },
      { type: "failed", code: "offline" },
    ]);
    expect(after.draft).toBe("最初の\n続き");
  });

  it("empties the box only when the text came from it; a starter tap keeps what was typed", () => {
    const typed: Conversation = { ...EMPTY_CONVERSATION, draft: "書きかけ" };
    expect(reduce(typed, { type: "send", text: "書きかけ", fromDraft: true }).draft).toBe("");
    expect(reduce(typed, { type: "send", text: "最近よく眠れない" }).draft).toBe("書きかけ");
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

  it("restores a reply that was streaming when the page closed by putting its question back in the box", () => {
    const messages: UiMessage[] = [
      { role: "user", content: "a" },
      { role: "assistant", content: "ra", sig: "s" },
      { role: "user", content: "b" },
      { role: "assistant", content: "" },
    ];
    const after = reduce(EMPTY_CONVERSATION, {
      type: "restore",
      conversation: { messages, state: "t", mode: "teen", support: { show: true, resourceIds: ["x"] } },
    });
    expect(after).toMatchObject({ messages: messages.slice(0, 2), draft: "b", mode: "teen", status: "idle" });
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

  it("drops a reply that never arrived together with its question, so pairs never shift", () => {
    expect(historyFor([u("a"), a(""), u("b"), a("c")], "d")).toEqual([
      { role: "user", content: "b" },
      { role: "assistant", content: "c" },
      { role: "user", content: "d" },
    ]);
    expect(historyFor([u("a")], "b")).toEqual([{ role: "user", content: "b" }]);
  });

  it("leaves out messages the server would reject, so one bad message can't block every later turn", () => {
    const tooLong = a("x".repeat(6_001));
    const invisible = u("\u200B\u2060");
    expect(historyFor([u("a"), tooLong, u("b"), a("c")], "d")).toEqual([
      { role: "user", content: "b" },
      { role: "assistant", content: "c" },
      { role: "user", content: "d" },
    ]);
    expect(historyFor([invisible, a("r"), u("b"), a("c")], "d")).toEqual([
      { role: "user", content: "b" },
      { role: "assistant", content: "c" },
      { role: "user", content: "d" },
    ]);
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

describe("where the crisis 'resting' note goes", () => {
  const card = { show: true, resourceIds: ["emergency-119"] };

  it("inside the conversation, above the card, when someone in crisis can't get a reply", () => {
    expect(noticeInChat({ error: "resting_crisis", support: card })).toBe(true);
  });

  it("inside the conversation too while the kill switch is on, for everyone", () => {
    expect(noticeInChat({ error: "paused", support: card })).toBe(true);
  });

  it("in the banner otherwise", () => {
    expect(noticeInChat({ error: "resting", support: card })).toBe(false);
    expect(noticeInChat({ error: "resting_crisis", support: { show: false, resourceIds: [] } })).toBe(false);
    expect(noticeInChat({ error: "offline", support: card })).toBe(false);
  });
});
