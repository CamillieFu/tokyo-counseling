import { describe, expect, it, vi } from "vitest";
import type { ChatEvent } from "@/core/contracts/chat";
import { postChat, readNdjson, runTurn } from "@/ui/chat/client";
import { EMPTY_CONVERSATION, reduce, type Action, type Conversation } from "@/ui/chat/conversation";

const encoder = new TextEncoder();
const lines = (...events: object[]) => events.map((e) => `${JSON.stringify(e)}\n`).join("");

/** A body that arrives in the given chunks, split anywhere, even inside a character. */
function body(...chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks)
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      controller.close();
    },
  });
}

async function collect(events: AsyncIterable<ChatEvent>) {
  const out: ChatEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

const meta = { type: "meta", mode: "anonymous", support: { show: false, resourceIds: [] }, state: "t" };
const done = { type: "done", sig: "s", state: "t" };

describe("readNdjson", () => {
  it("reads events split across chunks, including a character split in half", () => {
    const text = lines(meta, { type: "text", delta: "眠" }, done);
    const bytes = encoder.encode(text);
    const at = encoder.encode(text.slice(0, text.indexOf("眠"))).length + 1; // inside 眠's three UTF-8 bytes
    return expect(collect(readNdjson(body(bytes.slice(0, at), bytes.slice(at))))).resolves.toEqual([
      meta,
      { type: "text", delta: "眠" },
      done,
    ]);
  });

  it("skips lines that aren't valid events, and reads a last line without a newline", async () => {
    const stream = body("not json\n", `${JSON.stringify({ type: "debug" })}\n`, "\n", JSON.stringify(done));
    await expect(collect(readNdjson(stream))).resolves.toEqual([done]);
  });
});

describe("postChat", () => {
  const request = { messages: [{ role: "user" as const, content: "x" }], locale: "ja" as const };
  const signal = new AbortController().signal;
  const respond = (response: Response) => vi.fn<typeof fetch>(async () => response);

  it("posts JSON to /api/chat and returns the event stream", async () => {
    const fetchImpl = respond(new Response(lines(meta, done), { status: 200 }));
    const result = await postChat(request, signal, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith("/api/chat", expect.objectContaining({ method: "POST", signal }));
    expect(result.kind).toBe("stream");
    if (result.kind === "stream") await expect(collect(result.events)).resolves.toEqual([meta, done]);
  });

  it("returns the server's code, card and state for an error", async () => {
    const error = {
      error: { code: "rate_limited" },
      support: { show: true, resourceIds: ["a"] },
      state: "t9",
    };
    const result = await postChat(request, signal, respond(Response.json(error, { status: 429 })));
    expect(result).toEqual({ kind: "failed", code: "rate_limited", support: error.support, state: "t9" });
  });

  it.each<[string, () => Promise<Response>, string]>([
    ["no network", () => Promise.reject(new TypeError("Failed to fetch")), "offline"],
    ["a 502 page from a proxy", async () => new Response("<html>", { status: 502 }), "upstream_unavailable"],
    ["a 404 page", async () => new Response("<html>", { status: 404 }), "internal"],
    [
      "an unknown error body",
      async () => Response.json({ error: { code: "nope" } }, { status: 400 }),
      "internal",
    ],
  ])("turns %s into a calm code", async (_name, answer, code) => {
    await expect(postChat(request, signal, vi.fn<typeof fetch>(answer))).resolves.toEqual({
      kind: "failed",
      code,
    });
  });
});

describe("runTurn", () => {
  async function turn(response: Response | (() => Promise<Response>), signal = new AbortController().signal) {
    let state: Conversation = EMPTY_CONVERSATION;
    const actions: Action[] = [];
    const dispatch = (action: Action) => {
      actions.push(action);
      state = reduce(state, action);
    };
    const fetchImpl = vi.fn<typeof fetch>(typeof response === "function" ? response : async () => response);
    await runTurn({
      text: "眠れない",
      conversation: EMPTY_CONVERSATION,
      locale: "ja",
      dispatch,
      signal,
      fetchImpl,
    });
    return { state, actions, fetchImpl };
  }

  it("sends the history and token, then applies every event", async () => {
    const { state, fetchImpl } = await turn(new Response(lines(meta, { type: "text", delta: "うん" }, done)));
    const sent = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)) as { messages: unknown[] };
    expect(sent.messages).toEqual([{ role: "user", content: "眠れない" }]);
    expect(state.messages.at(-1)).toEqual({ role: "assistant", content: "うん", sig: "s" });
  });

  it("tells the reducer whether the text came from the box", async () => {
    const actions: Action[] = [];
    await runTurn({
      text: "x",
      fromDraft: true,
      conversation: EMPTY_CONVERSATION,
      locale: "ja",
      signal: new AbortController().signal,
      fetchImpl: async () => new Response(lines(meta, done)),
      dispatch: (action) => actions.push(action),
    });
    expect(actions[0]).toEqual({ type: "send", text: "x", fromDraft: true });
  });

  it("dispatches a calm failure when the request fails", async () => {
    const { state } = await turn(Response.json({ error: { code: "too_long" } }, { status: 413 }));
    expect(state).toMatchObject({ error: "too_long", draft: "眠れない", messages: [] });
  });

  it("ends a stream that stopped without done as upstream_unavailable", async () => {
    const { state } = await turn(new Response(lines(meta, { type: "text", delta: "途中" })));
    expect(state).toMatchObject({ error: "upstream_unavailable", status: "idle" });
  });

  it("ends a stream that broke mid-way as upstream_unavailable", async () => {
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(lines(meta)));
        controller.error(new Error("network"));
      },
    });
    const { state } = await turn(new Response(broken));
    expect(state).toMatchObject({ error: "upstream_unavailable", draft: "眠れない" });
  });

  it("ends silently when the person cancelled (start over, idle wipe)", async () => {
    const controller = new AbortController();
    const { actions } = await turn(async () => {
      controller.abort();
      return new Response(lines(meta, done));
    }, controller.signal);
    expect(actions.map((action) => action.type)).toEqual(["send"]);
  });

  it("stops applying events once cancelled mid-stream", async () => {
    const controller = new AbortController();
    const applied: Action[] = [];
    await runTurn({
      text: "x",
      conversation: EMPTY_CONVERSATION,
      locale: "ja",
      signal: controller.signal,
      fetchImpl: async () => new Response(lines(meta, { type: "text", delta: "a" }, done)),
      dispatch: (action) => {
        applied.push(action);
        if (action.type === "event") controller.abort(); // start over pressed after the first event
      },
    });
    expect(applied.map((action) => action.type)).toEqual(["send", "event"]);
  });
});
