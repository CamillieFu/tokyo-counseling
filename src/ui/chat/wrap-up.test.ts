import { describe, expect, it, vi } from "vitest";
import { EMPTY_CONVERSATION, wrapUpHistory, type Conversation, type UiMessage } from "@/ui/chat/conversation";
import { canWrapUp, requestWrapUp } from "@/ui/chat/wrap-up";

const MESSAGES: UiMessage[] = [
  { role: "user", content: "中2なんだけど" },
  { role: "assistant", content: "そうなんだ。", sig: "s1" },
];
const teen: Conversation = { ...EMPTY_CONVERSATION, mode: "teen", messages: MESSAGES, state: "token" };

const respond = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(
    async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );
const ask = (fetchImpl: typeof fetch, conversation: Conversation = teen) =>
  requestWrapUp({ conversation, locale: "ja", signal: new AbortController().signal, fetchImpl });

describe("canWrapUp", () => {
  it.each([
    ["a teen conversation after a reply", teen, true],
    ["an anonymous conversation", { ...teen, mode: "anonymous" }, false],
    ["while a reply is coming", { ...teen, status: "streaming" }, false],
    ["before any token", { ...teen, state: undefined }, false],
    ["before any reply", { ...teen, messages: [{ role: "user", content: "x" }] }, false],
  ] as const)("offers it for %s: %s", (_name, conversation, offered) => {
    expect(canWrapUp(conversation)).toBe(offered);
  });
});

describe("wrapUpHistory", () => {
  it("keeps the conversation ending with Hidamari's reply, and drops an unanswered question", () => {
    expect(wrapUpHistory([...MESSAGES, { role: "user", content: "まだ返事がない" }])).toEqual([
      { role: "user", content: "中2なんだけど" },
      { role: "assistant", content: "そうなんだ。", sig: "s1" },
    ]);
  });

  it("stays within 100 messages, starting with the person", () => {
    const long: UiMessage[] = Array.from({ length: 120 }, (_, i) =>
      i % 2 === 0 ? { role: "user", content: `u${i}` } : { role: "assistant", content: `a${i}` },
    );
    const history = wrapUpHistory(long);
    expect(history.length).toBeLessThanOrEqual(100);
    expect(history[0]?.role).toBe("user");
  });
});

describe("requestWrapUp", () => {
  it("sends the conversation and its token, and returns the memo", async () => {
    const fetchImpl = respond(200, { kimochiMemo: "くやしかった。", keepPrivate: true });
    await expect(ask(fetchImpl)).resolves.toEqual({
      kind: "memo",
      kimochiMemo: "くやしかった。",
      keepPrivate: true,
    });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("/api/chat/wrap-up");
    expect(JSON.parse(String(init?.body))).toEqual({ messages: MESSAGES, locale: "ja", state: "token" });
  });

  it("treats a missing keepPrivate as false", async () => {
    await expect(ask(respond(200, { kimochiMemo: "x" }))).resolves.toMatchObject({ keepPrivate: false });
  });

  it.each([
    ["the server's code", respond(429, { error: { code: "rate_limited" } }), "rate_limited"],
    ["a proxy's error page", respond(502, "<html>"), "upstream_unavailable"],
    ["a response that isn't a memo", respond(200, { memo: "x" }), "internal"],
    ["no connection", vi.fn<typeof fetch>(async () => Promise.reject(new TypeError("offline"))), "offline"],
  ])("turns %s into a calm code", async (_name, fetchImpl, code) => {
    await expect(ask(fetchImpl)).resolves.toEqual({ kind: "failed", code });
  });

  it("doesn't call the server without a token", async () => {
    const fetchImpl = respond(200, {});
    await expect(ask(fetchImpl, { ...teen, state: undefined })).resolves.toEqual({
      kind: "failed",
      code: "invalid_request",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
