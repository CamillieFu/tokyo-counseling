import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WrapUpResult } from "@/application/wrap-up";

// The route's own job: origin, body size, validation and status codes. The wrap-up itself is the use
// case's (tested there); here it's a stand-in.

const calls: unknown[] = [];
let respond: () => Promise<WrapUpResult> = () => Promise.reject(new Error("not set"));
let rootFails = false;
vi.mock("@/composition/root", () => ({
  getRoot: () => {
    if (rootFails) throw new Error("TOKEN_SIGNING_KEYS is missing");
    return {
      wrapUp: (input: unknown) => {
        calls.push(input);
        return respond();
      },
      isAllowedOrigin: (origin: string | null) => origin === "http://localhost:3000",
    };
  },
}));

const { POST } = await import("./route");

const valid = {
  messages: [
    { role: "user", content: "中2なんだけど" },
    { role: "assistant", content: "そうなんだ。" },
  ],
  locale: "ja",
  state: "token",
};

function post(body: string | object, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3000/api/chat/wrap-up", {
    method: "POST",
    headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  calls.length = 0;
  rootFails = false;
});

describe("POST /api/chat/wrap-up", () => {
  it("returns the memo as JSON, uncached, with care only when it applies", async () => {
    respond = async () => ({ kind: "memo", kimochiMemo: "くやしかった。", care: undefined });
    const response = await POST(post(valid));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ kimochiMemo: "くやしかった。" });

    respond = async () => ({ kind: "memo", kimochiMemo: "x", care: "danger" });
    await expect((await POST(post(valid))).json()).resolves.toEqual({ kimochiMemo: "x", care: "danger" });
  });

  it.each([
    [{ kind: "not_available" } as const, 400, "invalid_request"],
    [{ kind: "rate_limited", retryAfterSeconds: 30 } as const, 429, "rate_limited"],
    [{ kind: "resting" } as const, 429, "resting"],
    [{ kind: "unavailable" } as const, 500, "upstream_unavailable"],
  ])("answers %o with %i %s", async (result, status, code) => {
    respond = async () => result;
    const response = await POST(post(valid));
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: { code } });
    if (code === "rate_limited") expect(response.headers.get("retry-after")).toBe("30");
  });

  it("ends with the person's message too (any ending is fine)", async () => {
    respond = async () => ({ kind: "memo", kimochiMemo: "x", care: undefined });
    const response = await POST(post({ ...valid, messages: [{ role: "user", content: "うん" }] }));
    expect(response.status).toBe(200);
  });

  it.each([
    ["no token", { ...valid, state: undefined }],
    ["out-of-order messages", { ...valid, messages: [{ role: "assistant", content: "x" }] }],
    ["an unknown field", { ...valid, extra: 1 }],
    ["not JSON", "{"],
  ])("rejects %s without calling the use case", async (_name, body) => {
    const response = await POST(post(body));
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("answers 413, like /api/chat, when a message is simply too long", async () => {
    const response = await POST(
      post({ ...valid, messages: [{ role: "user", content: "あ".repeat(5_000) }] }),
    );
    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: { code: "too_long" } });
    expect(calls).toHaveLength(0);
  });

  it("refuses another site's request, and a body over the limit", async () => {
    expect((await POST(post(valid, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(post(valid, { "content-length": "3000000" }))).status).toBe(413);
    expect((await POST(post({ ...valid, padding: "x".repeat(2_100_000) }))).status).toBe(413);
  });

  it("answers a calm 500 when the root can't start or the use case throws", async () => {
    rootFails = true;
    expect((await POST(post(valid))).status).toBe(500);
    rootFails = false;
    respond = () => Promise.reject(new Error("bug"));
    const response = await POST(post(valid));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: { code: "internal" } });
  });
});
