import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SendMessageResult } from "@/application/send-message";
import type { ChatEvent } from "@/core/contracts/chat";

// The route's own job: origin, body size, validation, status codes and NDJSON framing. The turn
// itself is SendMessage's (tested there); here it's a stand-in.

// A plain stand-in rather than vi.fn: this vitest reports an error thrown inside a vi.fn
// implementation as a test failure even when the route catches it.
const calls: unknown[] = [];
let respond: () => Promise<SendMessageResult> = () => Promise.reject(new Error("not set"));
vi.mock("@/composition/root", () => ({
  getRoot: () => ({
    sendMessage: (input: unknown) => {
      calls.push(input);
      return respond();
    },
    isAllowedOrigin: (origin: string | null) => origin === "http://localhost:3000",
  }),
}));

const { POST } = await import("./route");

const URL = "http://localhost:3000/api/chat";
const valid = { messages: [{ role: "user", content: "最近ちょっと眠れなくて" }], locale: "ja" };

function post(body: string | object, headers: Record<string, string> = {}) {
  return new Request(URL, {
    method: "POST",
    headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function* from(events: ChatEvent[]): AsyncGenerator<ChatEvent> {
  yield* events;
}

beforeEach(() => {
  calls.length = 0;
});

describe("POST /api/chat", () => {
  it("streams each event as one JSON line, uncached", async () => {
    const events: ChatEvent[] = [
      { type: "meta", mode: "anonymous", support: { show: false, resourceIds: [] }, state: "t" },
      { type: "text", delta: "そうなんだ" },
      { type: "done", sig: "s", state: "t" },
    ];
    respond = async () => ({ kind: "stream", events: from(events) });
    const response = await POST(post(valid));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/x-ndjson/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const lines = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as ChatEvent);
    expect(lines).toEqual(events);
  });

  it.each<[string, Request, number, string]>([
    ["another origin", post(valid, { origin: "https://evil.example" }), 403, "forbidden_origin"],
    [
      "a missing origin",
      new Request(URL, { method: "POST", body: JSON.stringify(valid) }),
      403,
      "forbidden_origin",
    ],
    ["broken JSON", post("{not json"), 400, "invalid_request"],
    ["a body that fails validation", post({ messages: [], locale: "ja" }), 400, "invalid_request"],
    [
      "a message over 2,000 characters",
      post({ messages: [{ role: "user", content: "あ".repeat(2_001) }], locale: "ja" }),
      413,
      "too_long",
    ],
    ["a declared body over the limit", post(valid, { "content-length": "3000000" }), 413, "too_long"],
    ["an actual body over the limit", post(`"${"x".repeat(2_000_001)}"`), 413, "too_long"],
  ])("rejects %s with a code, never a message", async (_name, request, status, code) => {
    const response = await POST(request);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code } });
    expect(calls).toHaveLength(0);
  });

  it("answers a rate limit with 429, Retry-After and the contacts already shown", async () => {
    respond = async () => ({
      kind: "rate_limited",
      retryAfterSeconds: 42,
      resourceIds: ["emergency-119"],
    });
    const response = await POST(post(valid));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(await response.json()).toEqual({
      error: { code: "rate_limited" },
      support: { resourceIds: ["emergency-119"] },
    });
  });

  it("answers an unexpected failure before streaming with 500 internal", async () => {
    respond = async () => {
      throw new Error("secret detail");
    };
    const response = await POST(post(valid));
    expect(response.status).toBe(500);
    expect(await response.text()).toBe(JSON.stringify({ error: { code: "internal" } }));
  });

  it("ends a stream that breaks after it started with an internal error line, not a stack trace", async () => {
    respond = async () => ({
      kind: "stream",
      events: (async function* (): AsyncGenerator<ChatEvent> {
        yield { type: "text", delta: "a" };
        throw new Error("secret detail");
      })(),
    });
    const text = await (await POST(post(valid))).text();
    expect(text).toBe(
      `${JSON.stringify({ type: "text", delta: "a" })}\n${JSON.stringify({ type: "error", code: "internal" })}\n`,
    );
  });

  it("stops the turn when the client goes away", async () => {
    let finished = false;
    respond = async () => ({
      kind: "stream",
      events: (async function* (): AsyncGenerator<ChatEvent> {
        try {
          yield { type: "text", delta: "a" };
          yield { type: "text", delta: "b" };
        } finally {
          finished = true;
        }
      })(),
    });
    const response = await POST(post(valid));
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    expect(finished).toBe(true);
  });
});
