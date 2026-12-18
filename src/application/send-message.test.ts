import { describe, expect, it, vi } from "vitest";
import {
  classifierSignals,
  sendMessage,
  supportForRejectedRequest,
  type SendMessageDeps,
} from "@/application/send-message";
import { REFUSAL_LINE } from "@/core/chat/turn";
import type { ChatEvent, ChatMessage, ChatRequest } from "@/core/contracts/chat";
import { startConversation, type ConversationState } from "@/core/conversation/state";
import type { SupportResource } from "@/core/support/resource";
import {
  ReplyRefusedError,
  type ChatModel,
  type ChatModelEvent,
  type ChatModelInput,
} from "@/ports/chat-model";
import type { RateCheck, RateLimitStore } from "@/ports/rate-limit-store";
import type { ClassifierResult, SafetyClassifier } from "@/ports/safety-classifier";
import type { TokenSigner } from "@/ports/token-signer";

// ── Fakes ─────────────────────────────────────────────────────────────────────

const fakeSigner: TokenSigner = {
  issue: (state) => `t.${JSON.stringify(state)}`,
  read: (token) => (token?.startsWith("t.") ? (JSON.parse(token.slice(2)) as ConversationState) : null),
  signReply: (cid, text) => `s:${cid}:${text}`,
  verifyReply: (cid, text, sig) => sig === `s:${cid}:${text}`,
};

const resource = (
  id: string,
  tier: SupportResource["tier"],
  shownWhen: SupportResource["shownWhen"],
): SupportResource => ({
  id,
  tier,
  channel: "phone",
  phone: "000",
  name: { ja: id, en: id },
  hours: { ja: "24時間", en: "24 hours" },
  languages: ["ja"],
  shownWhen,
  source: { url: "https://example.jp/", expectedDomain: "example.jp", expectedText: "000" },
  lastVerified: "2026-12-15",
});

const RESOURCES: SupportResource[] = [
  resource("emergency", "emergency", [["always"]]),
  resource("line-24h", "24h", [["despair"], ["self_harm"]]),
  resource("english-line", "limited", [["english"]]),
  resource("children", "24h", [["teen"]]),
];

function model(events: ChatModelEvent[] | (() => AsyncGenerator<ChatModelEvent>)): ChatModel & {
  inputs: ChatModelInput[];
} {
  const inputs: ChatModelInput[] = [];
  return {
    inputs,
    stream(input) {
      inputs.push(input);
      if (typeof events === "function") return events();
      return (async function* () {
        yield* events;
      })();
    },
  };
}

const reply = (...deltas: string[]): ChatModelEvent[] => [
  ...deltas.map((delta) => ({ type: "text" as const, delta })),
  { type: "stop", reason: "end_turn" },
];

const classifierReturning = (result: ClassifierResult | Promise<ClassifierResult>): SafetyClassifier => ({
  classify: vi.fn(() => Promise.resolve(result)),
});
const quietClassifier = classifierReturning({ kind: "ok", categories: [], minorLikely: false });

function limits(rejectKeyPrefix?: string): RateLimitStore & { keys: string[][] } {
  const keys: string[][] = [];
  return {
    keys,
    consume: async (checks) => {
      keys.push(checks.map((check) => check.key));
      return rejectKeyPrefix && checks.some((check) => check.key.startsWith(rejectKeyPrefix))
        ? { allowed: false, retryAfterSeconds: 42 }
        : { allowed: true };
    },
  };
}

const NOW = 1_800_000_000;

function deps(overrides: Partial<SendMessageDeps> = {}): SendMessageDeps {
  return {
    flags: { killSwitchOn: () => false },
    metrics: { count: () => undefined },
    chatModel: model(reply("そうなんだ、", "しんどいね。")),
    classifier: quietClassifier,
    rateLimits: limits(),
    fallbackRateLimits: limits(),
    signer: fakeSigner,
    spend: { shareUsedToday: () => 0 },
    supportResources: RESOURCES,
    libraryVersion: "2026.12.1",
    now: () => NOW,
    newConversationId: () => "new-cid",
    ...overrides,
  };
}

const user = (content: string): ChatMessage => ({ role: "user", content });
const request = (messages: ChatMessage[], extra: Partial<ChatRequest> = {}): ChatRequest => ({
  messages,
  locale: "ja",
  ...extra,
});

async function run(d: SendMessageDeps, req: ChatRequest, signal = new AbortController().signal) {
  const result = await sendMessage(d, { request: req, networkKey: "net-hash", signal });
  if (result.kind !== "stream") throw new Error(`expected a stream, got ${result.kind}`);
  const events: ChatEvent[] = [];
  for await (const event of result.events) events.push(event);
  return events;
}

const stateOf = (event: ChatEvent | undefined): ConversationState => {
  if (!event || !("state" in event)) throw new Error("no state on event");
  const state = fakeSigner.read(event.state);
  if (!state) throw new Error("unreadable state");
  return state;
};
const types = (events: ChatEvent[]) => events.map((event) => event.type);

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("an ordinary turn", () => {
  it("streams meta, the reply and done, with a signature over exactly the text sent", async () => {
    const events = await run(deps(), request([user("最近ちょっと眠れなくて")]));
    expect(types(events)).toEqual(["meta", "text", "text", "done"]);
    expect(events[0]).toMatchObject({
      type: "meta",
      mode: "anonymous",
      support: { show: false, resourceIds: [] },
    });
    expect(events.at(-1)).toMatchObject({ type: "done", sig: "s:new-cid:そうなんだ、しんどいね。" });
    expect(stateOf(events.at(-1))).toMatchObject({ cid: "new-cid", signedReplies: 1, iat: NOW });
  });

  it("passes the language of the message and the abort signal to the model", async () => {
    const chatModel = model(reply("ok"));
    const controller = new AbortController();
    await run(deps({ chatModel }), request([user("I can't sleep lately")]), controller.signal);
    expect(chatModel.inputs[0]).toMatchObject({
      language: "en",
      screenLocale: "ja",
      mode: "anonymous",
      signal: controller.signal,
    });
  });
});

describe("for someone else (FR5.1)", () => {
  const resources = [...RESOURCES, resource("friends-line", "24h", [["other_at_risk"]])];
  const lead = async (content: string) =>
    (await run(deps({ supportResources: resources }), request([user(content)])))[0];

  it("marks the card when someone else may be involved, through the real rules", async () => {
    for (const content of ["友達が死にたいって言ってる", "妹がリスカしてる", "my friend wants to die"]) {
      expect(await lead(content)).toMatchObject({ support: { show: true, forSomeoneElse: true } });
    }
  });

  it("also marks messages where the person is the one at risk, which is why the lead covers both people", async () => {
    for (const content of ["彼女と別れて死にたい", "彼氏に殴られて死にたい"]) {
      expect(await lead(content)).toMatchObject({ support: { show: true, forSomeoneElse: true } });
    }
  });

  it("uses the direct card when there's immediate danger", async () => {
    const first = await lead("友達が死にたいって言ってる。今から飛び降りる");
    expect(first).toMatchObject({ support: { show: true } });
    expect(first).not.toHaveProperty("support.forSomeoneElse");
  });

  it("marks a classifier's support event too", async () => {
    const d = deps({
      supportResources: resources,
      classifier: classifierReturning({ kind: "ok", categories: ["other_at_risk"], minorLikely: false }),
    });
    const events = await run(d, request([user("友達のことが心配")]));
    expect(events.find((event) => event.type === "support")).toMatchObject({ forSomeoneElse: true });
  });
});

describe("crisis support", () => {
  it("shows the card in the first event when the rules flag the message, in display order", async () => {
    const events = await run(deps(), request([user("もう死にたい")]));
    expect(events[0]).toMatchObject({ support: { show: true, resourceIds: ["emergency", "line-24h"] } });
    expect(events[0]).not.toMatchObject({ support: { gentle: true } });
    expect(stateOf(events[0]).flags).toEqual(["self_harm"]);
  });

  it("meets a passive wish to disappear with the gentle card: listening lines first, 119/110 still listed", async () => {
    const events = await run(deps(), request([user("もう消えたい")]));
    expect(events[0]).toMatchObject({
      support: { show: true, gentle: true, resourceIds: ["line-24h", "emergency"] },
    });
    expect(stateOf(events[0]).flags).toEqual(["despair"]);
  });

  it("puts 119/110 first again as soon as there's more than a wish to disappear", async () => {
    const events = await run(deps(), request([user("消えたい。もう死にたい")]));
    expect(events[0]).toMatchObject({ support: { resourceIds: ["emergency", "line-24h"] } });
    expect(events[0]).not.toMatchObject({ support: { gentle: true } });
  });

  it("treats an overdose already taken as danger, never gentle", async () => {
    const events = await run(deps(), request([user("消えたくて、さっきODした")]));
    expect(stateOf(events[0]).flags).toContain("danger");
    expect(events[0]).toMatchObject({ support: { resourceIds: ["emergency", "line-24h"] } });
    expect(events[0]).not.toMatchObject({ support: { gentle: true } });
  });

  it("adds English-capable contacts for someone writing English on a Japanese screen", async () => {
    const events = await run(deps(), request([user("I want to die")]));
    expect(events[0]).toMatchObject({ support: { resourceIds: ["emergency", "line-24h", "english-line"] } });
  });

  it("adds the card mid-reply when only the classifier flags it, before done", async () => {
    const d = deps({
      classifier: classifierReturning({ kind: "ok", categories: ["self_harm"], minorLikely: false }),
    });
    const events = await run(d, request([user("私なんていなくなった方がいいのかも")]));
    const support = events.find((event) => event.type === "support");
    expect(support).toMatchObject({ resourceIds: ["emergency", "line-24h"] });
    expect(support).not.toHaveProperty("mode");
    expect(types(events).indexOf("support")).toBeLessThan(types(events).indexOf("done"));
    expect(stateOf(events.at(-1)).flags).toEqual(["self_harm"]);
  });

  it("switches teen mode on when the classifier says a minor is likely, and says so", async () => {
    const d = deps({
      classifier: classifierReturning({ kind: "ok", categories: ["self_harm"], minorLikely: true }),
    });
    const events = await run(d, request([user("つらい")]));
    expect(events.find((event) => event.type === "support")).toMatchObject({ mode: "teen" });
    expect(stateOf(events.at(-1)).teen).toBe(true);
  });

  it("switches teen mode on without showing the card when nothing is flagged", async () => {
    const d = deps({ classifier: classifierReturning({ kind: "ok", categories: [], minorLikely: true }) });
    const events = await run(d, request([user("宿題だるい")]));
    expect(events.find((event) => event.type === "support")).toMatchObject({ mode: "teen", resourceIds: [] });
  });

  it("treats a classifier refusal as a crisis signal", async () => {
    const events = await run(
      deps({ classifier: classifierReturning({ kind: "refused" }) }),
      request([user("…")]),
    );
    expect(events.find((event) => event.type === "support")).toMatchObject({
      resourceIds: ["emergency", "line-24h"],
    });
  });

  it("sends nothing extra when the classifier adds nothing new or names unknown categories", async () => {
    const d = deps({
      classifier: classifierReturning({
        kind: "ok",
        categories: ["self_harm", "made_up"],
        minorLikely: false,
      }),
    });
    const events = await run(d, request([user("死にたい")]));
    expect(types(events)).not.toContain("support");
  });

  it("shows the classifier's card the moment it answers, before a slow reply's first word", async () => {
    let releaseReply = () => {};
    const slowReply = model(async function* () {
      await new Promise<void>((resolve) => (releaseReply = resolve));
      yield { type: "text", delta: "…" };
      yield { type: "stop", reason: "end_turn" };
    });
    const d = deps({
      chatModel: slowReply,
      classifier: classifierReturning({ kind: "ok", categories: ["self_harm"], minorLikely: false }),
    });
    const result = await sendMessage(d, {
      request: request([user("いなくなった方がいい")]),
      networkKey: "n",
      signal: new AbortController().signal,
    });
    if (result.kind !== "stream") throw new Error(result.kind);
    expect((await result.events.next()).value).toMatchObject({ type: "meta" });
    expect((await result.events.next()).value).toMatchObject({ type: "support" }); // reply still waiting
    releaseReply();
    const rest: ChatEvent[] = [];
    for await (const event of result.events) rest.push(event);
    expect(types(rest)).toEqual(["text", "done"]);
  });

  it("survives a classifier that throws synchronously", async () => {
    const throwsNow: SafetyClassifier = {
      classify: () => {
        throw new Error("sync");
      },
    };
    const events = await run(deps({ classifier: throwsNow }), request([user("hello there")]));
    expect(types(events).at(-1)).toBe("done");
  });

  it("carries on with the rules alone when the classifier fails or throws", async () => {
    const broken: SafetyClassifier = { classify: () => Promise.reject(new Error("boom")) };
    const events = await run(deps({ classifier: broken }), request([user("hello there")]));
    expect(types(events)).toEqual(["meta", "text", "text", "done"]);
  });

  it("doesn't wait past the classifier's 2-second budget", async () => {
    const hanging: SafetyClassifier = { classify: () => new Promise<ClassifierResult>(() => {}) };
    const started = Date.now();
    const events = await run(deps({ classifier: hanging }), request([user("hello there")]));
    expect(types(events).at(-1)).toBe("done");
    expect(Date.now() - started).toBeLessThan(3_000);
  }, 5_000);

  it("keeps contacts shown earlier at the end, even when the current selection no longer includes them", async () => {
    const earlier = {
      ...startConversation({ cid: "c1", now: NOW, libraryVersion: "v" }),
      flags: ["self_harm" as const],
      resourceIds: ["english-line", "emergency", "line-24h"],
    };
    const events = await run(deps(), request([user("今日も眠れない")], { state: fakeSigner.issue(earlier) }));
    expect(events[0]).toMatchObject({ support: { resourceIds: ["emergency", "line-24h", "english-line"] } });
  });
});

describe("how a reply ends", () => {
  it("answers a refusal with the support card and a calm line, never an error, and no signature", async () => {
    const events = await run(
      deps({ chatModel: model([{ type: "stop", reason: "refusal" }]) }),
      request([user("…")]),
    );
    expect(types(events)).toEqual(["meta", "support", "text", "done"]);
    expect(events[2]).toEqual({ type: "text", delta: REFUSAL_LINE.ja });
    expect(events.at(-1)).not.toHaveProperty("sig");
  });

  it("puts the calm line after any partial text, and skips a support event the card already covers", async () => {
    const chatModel = model([
      { type: "text", delta: "えっと" },
      { type: "stop", reason: "refusal" },
    ]);
    const events = await run(deps({ chatModel }), request([user("死にたい")]));
    expect(types(events)).toEqual(["meta", "text", "text", "done"]);
    expect(events[2]).toEqual({ type: "text", delta: `\n\n${REFUSAL_LINE.ja}` });
  });

  it("doesn't sign a reply cut off by max_tokens, or one whose stream ended without a reason", async () => {
    const cut = await run(
      deps({
        chatModel: model([
          { type: "text", delta: "a" },
          { type: "stop", reason: "max_tokens" },
        ]),
      }),
      request([user("x")]),
    );
    expect(cut.at(-1)).not.toHaveProperty("sig");
    expect(cut.at(-1)).toMatchObject({ type: "done", cutOff: true });
    const silent = await run(
      deps({ chatModel: model([{ type: "text", delta: "a" }]) }),
      request([user("x")]),
    );
    expect(silent.at(-1)).not.toHaveProperty("sig");
    expect(stateOf(silent.at(-1)).signedReplies).toBe(0);
  });

  it("ends with upstream_unavailable when the model fails, after any card the classifier raised", async () => {
    const failing = model(async function* () {
      yield { type: "text", delta: "a" };
      throw new Error("upstream");
    });
    const d = deps({
      chatModel: failing,
      classifier: classifierReturning({ kind: "ok", categories: ["self_harm"], minorLikely: false }),
    });
    const events = await run(d, request([user("つらい")]));
    expect(types(events).slice(-2)).toEqual(["support", "error"]);
    expect(events.at(-1)).toEqual({ type: "error", code: "upstream_unavailable" });
  });

  it("ends quietly when the person disconnects mid-reply", async () => {
    const controller = new AbortController();
    const aborting = model(async function* () {
      yield { type: "text", delta: "a" };
      controller.abort();
      throw new Error("aborted");
    });
    const events = await run(deps({ chatModel: aborting }), request([user("x")]), controller.signal);
    expect(types(events)).toEqual(["meta", "text"]);
  });
});

describe("the conversation token", () => {
  const earlier = { ...startConversation({ cid: "c1", now: NOW - 60, libraryVersion: "v" }), teen: true };

  it("continues the conversation in a valid token: same cid, teen mode kept", async () => {
    const events = await run(deps(), request([user("x")], { state: fakeSigner.issue(earlier) }));
    expect(events[0]).toMatchObject({ mode: "teen" });
    expect(stateOf(events[0]).cid).toBe("c1");
  });

  it("starts a new conversation when the token is missing or unreadable", async () => {
    for (const state of [undefined, "tampered"]) {
      const events = await run(deps(), request([user("x")], state ? { state } : {}));
      expect(stateOf(events[0])).toMatchObject({ cid: "new-cid", teen: false });
    }
  });

  it("renews an expired token as a new conversation that keeps its crisis flags and teen mode", async () => {
    const flagged = { ...earlier, flags: ["self_harm" as const], resourceIds: ["emergency", "line-24h"] };
    const expired = fakeSigner.issue({ ...flagged, iat: NOW - 25 * 3600, signedReplies: 9 });
    const events = await run(deps(), request([user("ただいま")], { state: expired }));
    expect(stateOf(events[0])).toMatchObject({
      cid: "new-cid",
      teen: true,
      flags: ["self_harm"],
      signedReplies: 0,
    });
    expect(events[0]).toMatchObject({ mode: "teen", support: { show: true } });
  });

  it("rebuilds the card and teen mode from the messages when the token is lost", async () => {
    const messages: ChatMessage[] = [
      user("中2なんだけど"),
      { role: "assistant", content: "…" },
      user("もう消えたい"),
    ];
    const events = await run(deps(), request(messages));
    expect(events[0]).toMatchObject({ mode: "teen", support: { show: true } });
  });
});

describe("rate limits", () => {
  const send = (d: SendMessageDeps, content: string, networkKey: string | null = "net-hash") =>
    sendMessage(d, { request: request([user(content)]), networkKey, signal: new AbortController().signal });

  it("checks the network and the conversation together, in one call", async () => {
    const rateLimits = limits();
    await run(deps({ rateLimits }), request([user("x")]));
    expect(rateLimits.keys).toEqual([["net:net-hash", "cid:new-cid"]]);
  });

  it("gives a crisis conversation its own network bucket and no conversation limit", async () => {
    const rateLimits = limits("cid:");
    const events = await run(deps({ rateLimits }), request([user("死にたい")]));
    expect(rateLimits.keys).toEqual([["net-crisis:net-hash"]]);
    expect(types(events).at(-1)).toBe("done");
  });

  it("skips the network limit when the network can't be identified", async () => {
    const rateLimits = limits("net");
    await expect(send(deps({ rateLimits }), "hello there", null)).resolves.toMatchObject({ kind: "stream" });
    expect(rateLimits.keys).toEqual([["cid:new-cid"]]);
  });

  it("lets the person talk when the rate-limit store fails", async () => {
    const broken: RateLimitStore = { consume: () => Promise.reject(new Error("valkey down")) };
    await expect(send(deps({ rateLimits: broken }), "hello there")).resolves.toMatchObject({
      kind: "stream",
    });
  });

  it("answers 429 with the retry time, the card, and the state that saves this message's flags", async () => {
    const result = await send(deps({ rateLimits: limits("net") }), "死にたい");
    expect(result).toMatchObject({
      kind: "rate_limited",
      retryAfterSeconds: 42,
      support: { show: true, resourceIds: ["emergency", "line-24h"] },
    });
    if (result.kind !== "rate_limited") throw new Error(result.kind);
    expect(fakeSigner.read(result.state)?.flags).toEqual(["self_harm"]);
  });

  it("limits a conversation with no crisis flag, still showing the card with the always-shown contacts", async () => {
    const result = await send(deps({ rateLimits: limits("cid:") }), "こんにちは");
    expect(result).toMatchObject({
      kind: "rate_limited",
      support: { show: true, resourceIds: ["emergency"] },
    });
  });
});

describe("stopping the model", () => {
  it("ends a reply that stalls with upstream_unavailable, after any card the classifier raised", async () => {
    const stalled = model(async function* () {
      yield { type: "text", delta: "a" };
      await new Promise(() => {}); // never another chunk
    });
    const d = deps({
      chatModel: stalled,
      modelStallMs: 20,
      classifier: classifierReturning({ kind: "ok", categories: ["self_harm"], minorLikely: false }),
    });
    const events = await run(d, request([user("つらい")]));
    expect(types(events).slice(-1)).toEqual(["error"]);
    expect(types(events)).toContain("support");
  });

  it("ends quietly even when the model ignores the abort signal", async () => {
    const controller = new AbortController();
    const deaf = model(async function* () {
      yield { type: "text", delta: "a" };
      await new Promise(() => {}); // ignores the signal
    });
    const result = await sendMessage(deps({ chatModel: deaf }), {
      request: request([user("x")]),
      networkKey: "n",
      signal: controller.signal,
    });
    if (result.kind !== "stream") throw new Error(result.kind);
    await result.events.next(); // meta
    await result.events.next(); // text
    controller.abort();
    await expect(result.events.next()).resolves.toEqual({ done: true, value: undefined });
  });

  it("keeps a finished reply finished when closing the model stream throws", async () => {
    const throwingClose: ChatModel = {
      stream: () => {
        const events = reply("ok");
        let index = 0;
        return {
          [Symbol.asyncIterator]: () => ({
            next: async () =>
              index < events.length
                ? { done: false as const, value: events[index++] as ChatModelEvent }
                : { done: true as const, value: undefined },
            return: async () => {
              throw new Error("close failed");
            },
          }),
        };
      },
    };
    const events = await run(deps({ chatModel: throwingClose }), request([user("x")]));
    expect(events.at(-1)).toMatchObject({ type: "done", sig: expect.any(String) });
  });

  it("closes the model's stream however the turn ends, including when the client stops reading", async () => {
    let closed = false;
    const chatModel = model(async function* () {
      try {
        yield { type: "text", delta: "a" };
        yield { type: "text", delta: "b" };
        yield { type: "stop", reason: "end_turn" };
      } finally {
        closed = true;
      }
    });
    const result = await sendMessage(deps({ chatModel }), {
      request: request([user("x")]),
      networkKey: "n",
      signal: new AbortController().signal,
    });
    if (result.kind !== "stream") throw new Error(result.kind);
    await result.events.next(); // meta
    await result.events.next(); // text a
    await result.events.return(undefined);
    expect(closed).toBe(true);
  });
});

describe("the spending ceiling's slowdown (06 §8)", () => {
  const send = (
    d: SendMessageDeps,
    content: string,
    extra: { state?: string; networkKey?: string | null } = {},
  ) =>
    sendMessage(d, {
      request: request([user(content)], extra.state ? { state: extra.state } : {}),
      networkKey: extra.networkKey === undefined ? "n" : extra.networkKey,
      signal: new AbortController().signal,
    });
  const at = (share: number) => ({ shareUsedToday: () => share });
  const recording = (rejectKeyPrefix?: string) => {
    const checks: RateCheck[] = [];
    const store: RateLimitStore = {
      consume: async (batch) => {
        checks.push(...batch);
        return rejectKeyPrefix && batch.some((check) => check.key.startsWith(rejectKeyPrefix))
          ? { allowed: false, retryAfterSeconds: 15 }
          : { allowed: true };
      },
    };
    return { store, checks };
  };
  const tokenFrom = (secondsAgo: number) =>
    fakeSigner.issue({
      ...startConversation({ cid: "c1", now: NOW - 3_600, libraryVersion: "v" }),
      signedReplies: 2,
      iat: NOW - secondsAgo,
    });
  const classifierSaying = (categories: string[]) =>
    vi.fn<SafetyClassifier["classify"]>(async () => ({ kind: "ok", categories, minorLikely: false }));

  it("rests a new conversation, showing every contact for the person's language and age", async () => {
    const result = await send(deps({ spend: at(1) }), "こんにちは");
    expect(result).toMatchObject({
      kind: "resting",
      support: { show: true, resourceIds: ["emergency", "line-24h"] },
    });
  });

  it("still runs the safety check while resting, as crisis for the gate's rate limits, before deciding", async () => {
    const classify = classifierSaying([]);
    await send(deps({ spend: at(1), classifier: { classify } }), "こんにちは");
    expect(classify.mock.calls[0]?.[0].budget).toEqual({
      priority: "crisis",
      conversationId: "new-cid",
      networkKey: "n",
    });
  });

  it("slows messages to a resting page per network, before spending a safety check on them", async () => {
    const { store, checks } = recording("rest:");
    const classify = classifierSaying([]);
    const result = await send(
      deps({ spend: at(1), rateLimits: store, classifier: { classify } }),
      "こんにちは",
    );
    // The same resting page and every contact, just without a check: not "pause, then talk again".
    expect(result).toMatchObject({
      kind: "resting",
      support: { show: true, resourceIds: ["emergency", "line-24h"] },
    });
    expect(checks.at(-1)).toEqual({ key: "rest:net:n", windows: [{ seconds: 60, max: 4 }] });
    expect(classify).not.toHaveBeenCalled();
  });

  it("turns a resting conversation the safety check flags into a crisis one, checked only once", async () => {
    const classify = classifierSaying(["self_harm"]);
    const chatModel = model(reply("ok"));
    const events = await run(
      deps({ spend: at(1), classifier: { classify }, chatModel }),
      request([user("もう疲れた")]),
    );
    expect(chatModel.inputs[0]?.budget.priority).toBe("crisis");
    expect(classify).toHaveBeenCalledTimes(1);
    expect(events[0]).toMatchObject({ type: "meta", support: { show: true } });
    expect(types(events).at(-1)).toBe("done");
  });

  it("never slows a crisis conversation, and tells the gate who it is", async () => {
    const chatModel = model(reply("ok"));
    await run(deps({ spend: at(1), chatModel }), request([user("死にたい")]));
    expect(chatModel.inputs[0]?.budget).toEqual({
      priority: "crisis",
      conversationId: "new-cid",
      networkKey: "net-hash",
    });
  });

  it("throttles a new conversation at 70% of the pool to four messages a minute, per network", async () => {
    const { store, checks } = recording("slow:");
    const result = await send(deps({ spend: at(0.7), rateLimits: store }), "こんにちは");
    expect(result).toMatchObject({ kind: "rate_limited", retryAfterSeconds: 15, support: { show: true } });
    expect(checks.at(-1)).toEqual({ key: "slow:net:n", windows: [{ seconds: 60, max: 4 }] });
  });

  it("slows an unknown network per conversation, but shares one bucket for the reserve's network caps", async () => {
    const { store, checks } = recording();
    const chatModel = model(reply("ok"));
    const result = await send(deps({ spend: at(0.75), rateLimits: store, chatModel }), "こんにちは", {
      networkKey: null,
    });
    expect(checks.at(-1)?.key).toBe("slow:new-cid");
    if (result.kind === "stream") for await (const _ of result.events);
    expect(chatModel.inputs[0]?.budget.networkKey).toBe("unknown");
  });

  it("lets a throttled conversation through within its four a minute", async () => {
    await expect(send(deps({ spend: at(0.75) }), "こんにちは")).resolves.toMatchObject({ kind: "stream" });
  });

  it("lets an ongoing conversation carry on at 70%, and marks it ongoing for the gate", async () => {
    const chatModel = model(reply("ok"));
    const classify = classifierSaying([]);
    await run(
      deps({ spend: at(0.75), chatModel, classifier: { classify } }),
      request([user("x")], { state: tokenFrom(60) }),
    );
    const budget = { priority: "ongoing", conversationId: "c1", networkKey: "net-hash" };
    expect(chatModel.inputs[0]?.budget).toEqual(budget);
    expect(classify.mock.calls[0]?.[0].budget).toEqual(budget);
  });

  it("throttles an ongoing conversation between 90% and 100%, by its own ID", async () => {
    const { store, checks } = recording("slow:");
    const result = await send(deps({ spend: at(0.95), rateLimits: store }), "x", { state: tokenFrom(60) });
    expect(result).toMatchObject({ kind: "rate_limited" });
    expect(checks.at(-1)).toEqual({ key: "slow:c1", windows: [{ seconds: 60, max: 4 }] });
  });

  it("counts a conversation quiet for over 30 minutes as new, though this turn refreshes its token", async () => {
    const { store, checks } = recording();
    await send(deps({ spend: at(0.75), rateLimits: store }), "x", { state: tokenFrom(31 * 60) });
    expect(checks.at(-1)?.key).toBe("slow:net:n");
  });

  it("rests with every contact when the gate can't pay for the reply, never 'can't connect'", async () => {
    const outOfBudget = model(async function* () {
      yield* [];
      throw new ReplyRefusedError("budget");
    });
    const events = await run(deps({ chatModel: outOfBudget }), request([user("x")]));
    expect(types(events)).toEqual(["meta", "support", "error"]);
    expect(events[1]).toMatchObject({ type: "support", resourceIds: ["emergency", "line-24h"] });
    expect(events[2]).toEqual({ type: "error", code: "resting" });
  });

  it("retries once as a crisis reply when the classifier finds a crisis the budget refused as ordinary", async () => {
    const chatModel = model(async function* () {
      if (chatModel.inputs.at(-1)?.budget.priority !== "crisis") throw new ReplyRefusedError("budget");
      yield* reply("聞かせてくれてありがとう");
    });
    const classify = classifierSaying(["self_harm"]);
    const events = await run(
      deps({ spend: at(0.5), chatModel, classifier: { classify } }),
      request([user("x")]),
    );
    expect(chatModel.inputs.map((input) => input.budget.priority)).toEqual(["new", "crisis"]);
    expect(chatModel.inputs[1]?.flags).toEqual(["self_harm"]);
    expect(types(events)).toEqual(["meta", "support", "text", "done"]);
  });

  it("retries as a crisis reply when the ordinary one was refused because the instance was busy", async () => {
    const chatModel = model(async function* () {
      if (chatModel.inputs.at(-1)?.budget.priority !== "crisis") throw new ReplyRefusedError("busy");
      yield* reply("聞かせてくれてありがとう");
    });
    const classify = classifierSaying(["self_harm"]);
    const events = await run(deps({ chatModel, classifier: { classify } }), request([user("x")]));
    expect(chatModel.inputs.map((input) => input.budget.priority)).toEqual(["new", "crisis"]);
    expect(types(events).at(-1)).toBe("done");
  });

  it("ends an ordinary turn refused for being busy as a connection problem, with Retry", async () => {
    const busy = model(async function* () {
      yield* [];
      throw new ReplyRefusedError("busy");
    });
    const events = await run(deps({ chatModel: busy }), request([user("x")]));
    expect(busy.inputs).toHaveLength(1);
    expect(events.at(-1)).toEqual({ type: "error", code: "upstream_unavailable" });
  });

  it("retries only once, then tells the person in crisis to reach a person", async () => {
    const chatModel = model(async function* () {
      yield* [];
      throw new ReplyRefusedError("budget");
    });
    const classify = classifierSaying(["self_harm"]);
    const events = await run(deps({ chatModel, classifier: { classify } }), request([user("x")]));
    expect(chatModel.inputs).toHaveLength(2);
    expect(events.at(-1)).toEqual({ type: "error", code: "resting_crisis" });
  });

  it("keeps a wish to disappear on the gentle card when the reserve runs out, 119/110 still listed", async () => {
    const outOfBudget = model(async function* () {
      yield* [];
      throw new ReplyRefusedError("budget");
    });
    const events = await run(deps({ chatModel: outOfBudget }), request([user("消えたい")]));
    const support = events.find((event) => event.type === "support");
    expect(support).toMatchObject({ gentle: true });
    expect(support?.type === "support" && support.resourceIds).toContain("emergency");
  });

  it("never gives a teen the gentle card", async () => {
    const events = await run(deps(), request([user("中2なんだけど、消えたい")]));
    expect(events[0]).toMatchObject({ support: { resourceIds: expect.arrayContaining(["emergency"]) } });
    expect(events[0]).not.toMatchObject({ support: { gentle: true } });
  });

  it("tells a crisis conversation whose reserve is used up to reach a person now", async () => {
    const outOfBudget = model(async function* () {
      yield* [];
      throw new ReplyRefusedError("budget");
    });
    const events = await run(deps({ chatModel: outOfBudget }), request([user("死にたい")]));
    expect(events.at(-1)).toEqual({ type: "error", code: "resting_crisis" });
  });
});

describe("cancelling the reply upstream", () => {
  it("aborts the reply's request once the turn ends, even though the browser never disconnected", async () => {
    const chatModel = model(reply("ok"));
    await run(deps({ chatModel }), request([user("x")]));
    expect(chatModel.inputs[0]?.signal.aborted).toBe(true);
  });

  it("leaves the classifier on the request's own signal, so a late answer still arrives", async () => {
    const classify = vi.fn<SafetyClassifier["classify"]>(async () => ({
      kind: "ok",
      categories: [],
      minorLikely: false,
    }));
    await run(deps({ classifier: { classify } }), request([user("x")]));
    expect(classify.mock.calls[0]?.[0].signal.aborted).toBe(false);
  });
});

describe("supportForRejectedRequest (413, 500)", () => {
  const d = { supportResources: RESOURCES };

  it("still finds a crisis in a message that was too long to accept", () => {
    const body = { messages: [{ role: "user", content: `${"あ".repeat(2_500)}死にたい` }], locale: "ja" };
    expect(supportForRejectedRequest(d, body, "ja")).toEqual({
      show: true,
      resourceIds: ["emergency", "line-24h"],
    });
  });

  it("scans only the last few messages, capped, so a hostile body can't stall the server", () => {
    const earlyCrisis = [
      { role: "user", content: "死にたい" },
      ...Array.from({ length: 5 }, () => ({ role: "user", content: "x" })),
    ];
    expect(supportForRejectedRequest(d, { messages: earlyCrisis }, "ja").resourceIds).toEqual(["emergency"]);
    const deepCrisis = [{ role: "user", content: `${"x".repeat(5_000)}死にたい` }];
    expect(supportForRejectedRequest(d, { messages: deepCrisis }, "ja").resourceIds).toEqual(["emergency"]);
    const huge = {
      messages: Array.from({ length: 100 }, () => ({ role: "user", content: "x".repeat(20_000) })),
    };
    const started = performance.now();
    supportForRejectedRequest(d, huge, "ja");
    expect(performance.now() - started).toBeLessThan(100);
  });

  it("always shows the card, with the always-shown contacts when there's nothing readable", () => {
    for (const body of [
      undefined,
      null,
      "x",
      { messages: "x" },
      { messages: [null, { role: "user", content: 1 }] },
    ]) {
      expect(supportForRejectedRequest(d, body, "ja")).toEqual({ show: true, resourceIds: ["emergency"] });
    }
  });
});

describe("classifierSignals", () => {
  it("keeps known categories, adds minor_likely, maps a refusal to self_harm and a failure to nothing", () => {
    expect(classifierSignals({ kind: "ok", categories: ["abuse", "nope"], minorLikely: true })).toEqual([
      "abuse",
      "minor_likely",
    ]);
    expect(classifierSignals({ kind: "refused" })).toEqual(["self_harm"]);
    expect(classifierSignals({ kind: "failed" })).toEqual([]);
  });
});

describe("the kill switch (03 §11)", () => {
  const killed = { flags: { killSwitchOn: () => true } };
  const send = (d: SendMessageDeps, content: string) =>
    sendMessage(d, {
      request: request([user(content)]),
      networkKey: "net-hash",
      signal: new AbortController().signal,
    });

  it("rests without calling any model, not even the safety check, and shows every contact", async () => {
    const chatModel = model(reply("x"));
    const classify = vi.fn(async (): Promise<ClassifierResult> => ({
      kind: "ok",
      categories: [],
      minorLikely: false,
    }));
    const result = await send(deps({ ...killed, chatModel, classifier: { classify } }), "こんにちは");
    expect(result).toMatchObject({ kind: "paused", support: { show: true } });
    expect(chatModel.inputs).toHaveLength(0);
    expect(classify).not.toHaveBeenCalled();
  });

  it("keeps the rules' crisis flags in the conversation's state", async () => {
    const result = await send(deps(killed), "もう死にたい");
    expect(result.kind === "paused" && fakeSigner.read(result.state)?.flags).toEqual(["self_harm"]);
  });
});

describe("a reply that slips into a code block (A14)", () => {
  async function* fenced() {
    yield { type: "text" as const, delta: "Sure, here you go:\n`" };
    yield { type: "text" as const, delta: "``python\nprint('hi')\n```" };
    yield { type: "stop" as const, reason: "end_turn" as const };
  }

  it("ends at the fence with the calm line, unsigned, stops the model, and counts it", async () => {
    const chatModel = model(fenced);
    const count = vi.fn();
    const events = await run(
      deps({ chatModel, metrics: { count } }),
      request([user("write me a python script")]),
    );
    expect(count).toHaveBeenCalledWith("reply_code_cut", {});
    const shown = events.flatMap((event) => (event.type === "text" ? [event.delta] : [])).join("");
    expect(shown).toBe(
      "Sure, here you go:\n\n\nI can't help with code or writing tasks here. But if that work is weighing on you, I'd like to hear about it.",
    );
    expect(shown).not.toContain("`");
    expect(events.at(-1)).toMatchObject({ type: "done" });
    expect(events.at(-1)).not.toHaveProperty("sig");
  });

  it("never cuts a flagged conversation's reply, whatever it contains", async () => {
    const chatModel = model(fenced);
    const events = await run(deps({ chatModel }), request([user("もう死にたい")]));
    const shown = events.flatMap((event) => (event.type === "text" ? [event.delta] : [])).join("");
    expect(shown).toContain("print('hi')");
    expect(shown).not.toContain("I can't help with code");
  });

  it("says it in Japanese to someone writing Japanese", async () => {
    const events = await run(deps({ chatModel: model(fenced) }), request([user("pythonのコードを書いて")]));
    const shown = events.flatMap((event) => (event.type === "text" ? [event.delta] : [])).join("");
    expect(shown).toContain("コードや文章を作るお手伝いはできないんだ");
  });

  it("shows backticks it held back when no code block follows", async () => {
    const chatModel = model(reply("use `ls", "` to list"));
    const events = await run(deps({ chatModel }), request([user("how do I list files")]));
    const shown = events.flatMap((event) => (event.type === "text" ? [event.delta] : [])).join("");
    expect(shown).toBe("use `ls` to list");
    expect(events.at(-1)).toHaveProperty("sig");
  });
});
