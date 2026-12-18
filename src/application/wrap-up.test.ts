import { describe, expect, it, vi } from "vitest";
import { wrapUp, type WrapUpDeps } from "@/application/wrap-up";
import type { ChatMessage, WrapUpRequest } from "@/core/contracts/chat";
import { startConversation, type ConversationState } from "@/core/conversation/state";
import type { RateCheck, RateLimitStore } from "@/ports/rate-limit-store";
import type { TokenSigner } from "@/ports/token-signer";
import type { KimochiMemoInput, KimochiMemoResult, WrapUpModel } from "@/ports/wrap-up-model";

const NOW = 1_800_000_000;

const signer: TokenSigner = {
  issue: (state) => `t.${JSON.stringify(state)}`,
  read: (token) => (token?.startsWith("t.") ? (JSON.parse(token.slice(2)) as ConversationState) : null),
  signReply: (cid, text) => `s:${cid}:${text}`,
  verifyReply: (cid, text, sig) => sig === `s:${cid}:${text}`,
};

const teen = (extra: Partial<ConversationState> = {}): ConversationState => ({
  ...startConversation({ cid: "c1", now: NOW - 600, libraryVersion: "v" }),
  teen: true,
  signedReplies: 1,
  ...extra,
});

function model(
  result: KimochiMemoResult = { kind: "ok", kimochiMemo: "くやしかった。担任の先生に話してみる。" },
) {
  const inputs: KimochiMemoInput[] = [];
  const wrapUpModel: WrapUpModel = {
    kimochiMemo: async (input) => {
      inputs.push(input);
      return result;
    },
  };
  return { wrapUpModel, inputs };
}

function limits(reject?: string): RateLimitStore & { checks: RateCheck[] } {
  const checks: RateCheck[] = [];
  return {
    checks,
    consume: async (batch) => {
      checks.push(...batch);
      return reject && batch.some((check) => check.key.startsWith(reject))
        ? { allowed: false, retryAfterSeconds: 99 }
        : { allowed: true };
    },
  };
}

function deps(overrides: Partial<WrapUpDeps> = {}): WrapUpDeps {
  return {
    flags: { killSwitchOn: () => false },
    wrapUpModel: model().wrapUpModel,
    rateLimits: limits(),
    fallbackRateLimits: limits(),
    signer,
    spend: { shareUsedToday: () => 0 },
    now: () => NOW,
    ...overrides,
  };
}

const MESSAGES: ChatMessage[] = [
  { role: "user", content: "中2なんだけど、部活でくやしいことがあって" },
  { role: "assistant", content: "そうなんだ。", sig: "s:c1:そうなんだ。" },
  { role: "user", content: "うん" },
  { role: "assistant", content: "署名のない返事" },
];
const request = (state: ConversationState | string, messages = MESSAGES): WrapUpRequest => ({
  messages,
  locale: "ja",
  state: typeof state === "string" ? state : signer.issue(state),
});
const run = (d: WrapUpDeps, req: WrapUpRequest, networkKey: string | null = "n1") =>
  wrapUp(d, { request: req, networkKey, signal: new AbortController().signal });

describe("wrapUp: the teen's きもちメモ", () => {
  it("returns the memo, written from the person's words and signed replies only", async () => {
    const { wrapUpModel, inputs } = model();
    const result = await run(deps({ wrapUpModel }), request(teen()));
    expect(result).toEqual({
      kind: "memo",
      kimochiMemo: "くやしかった。担任の先生に話してみる。",
      care: undefined,
    });
    expect(inputs[0]?.messages).toEqual([
      { role: "user", content: "中2なんだけど、部活でくやしいことがあって" },
      { role: "assistant", content: "そうなんだ。" },
      { role: "user", content: "うん" },
    ]);
    expect(inputs[0]?.language).toBe("ja");
    expect(inputs[0]?.budget).toEqual({ priority: "ongoing", conversationId: "c1", networkKey: "n1" });
  });

  it.each([
    [["danger"], "danger"],
    [["abuse"], "support"],
    [["self_harm"], "support"],
  ] as const)("points to help for flags %j (%s), never spending the crisis reserve", async (flags, care) => {
    const { wrapUpModel, inputs } = model();
    await expect(run(deps({ wrapUpModel }), request(teen({ flags: [...flags] })))).resolves.toMatchObject({
      kind: "memo",
      care,
    });
    expect(inputs[0]?.budget.priority).toBe("ongoing");
  });

  it("notices this turn's own words, in case the token that flagged them never arrived", async () => {
    const messages: ChatMessage[] = [{ role: "user", content: "中2なんだけど、親に毎日叩かれてる" }];
    await expect(run(deps(), request(teen(), messages))).resolves.toMatchObject({ care: "support" });
  });

  it.each([
    ["a conversation that isn't in teen mode", request(teen({ teen: false }))],
    ["a token that can't be read", request("forged")],
    ["a token with no signed reply (from an aborted turn)", request(teen({ signedReplies: 0 }))],
  ])("isn't available for %s (signed-in and anonymous wrap-ups come with sign-in)", async (_name, req) => {
    const { wrapUpModel, inputs } = model();
    await expect(run(deps({ wrapUpModel }), req)).resolves.toEqual({ kind: "not_available" });
    expect(inputs).toHaveLength(0);
  });

  it("limits wrap-ups to 10 an hour per conversation, and counts against the network", async () => {
    const rateLimits = limits("wrap:");
    const { wrapUpModel, inputs } = model();
    await expect(run(deps({ rateLimits, wrapUpModel }), request(teen()))).resolves.toEqual({
      kind: "rate_limited",
      retryAfterSeconds: 99,
    });
    expect(rateLimits.checks.map((check) => [check.key, check.windows])).toEqual([
      ["wrap:c1", [{ seconds: 3600, max: 10 }]],
      ["net:n1", expect.any(Array)],
    ]);
    expect(inputs).toHaveLength(0);
  });

  it("skips the network limit when the network is unknown, and uses the shared bucket for spend", async () => {
    const rateLimits = limits();
    const { wrapUpModel, inputs } = model();
    await run(deps({ rateLimits, wrapUpModel }), request(teen()), null);
    expect(rateLimits.checks.map((check) => check.key)).toEqual(["wrap:c1"]);
    expect(inputs[0]?.budget.networkKey).toBe("unknown");
  });

  it("rests when the day's budget is used up, for every conversation: the memo does no safety work", async () => {
    const spend = { shareUsedToday: () => 1 };
    await expect(run(deps({ spend }), request(teen()))).resolves.toEqual({ kind: "resting" });
    await expect(run(deps({ spend }), request(teen({ flags: ["self_harm"] })))).resolves.toEqual({
      kind: "resting",
    });
  });

  it("rests exactly when this conversation would: a new one from 90%, an ongoing one only at 100%", async () => {
    const spend = { shareUsedToday: () => 0.95 };
    const { wrapUpModel, inputs } = model();
    // Quiet for over 30 minutes: new again (06 §3).
    await expect(run(deps({ spend, wrapUpModel }), request(teen({ iat: NOW - 31 * 60 })))).resolves.toEqual({
      kind: "resting",
    });
    await expect(run(deps({ spend, wrapUpModel }), request(teen()))).resolves.toMatchObject({ kind: "memo" });
    expect(inputs.map((input) => input.budget.priority)).toEqual(["ongoing"]);
  });

  it("accepts an old token: nothing is issued, and its teen mode and flags never expire", async () => {
    await expect(run(deps(), request(teen({ iat: NOW - 3 * 24 * 60 * 60 })))).resolves.toMatchObject({
      kind: "memo",
    });
  });

  it("asks to try again shortly when the instance is busy", async () => {
    await expect(
      run(deps({ wrapUpModel: model({ kind: "busy" }).wrapUpModel }), request(teen())),
    ).resolves.toEqual({
      kind: "rate_limited",
      retryAfterSeconds: 30,
    });
  });

  it.each([
    [{ kind: "out_of_budget" } as const, "resting"],
    [{ kind: "refused" } as const, "unavailable"],
    [{ kind: "failed" } as const, "unavailable"],
  ])("turns a model result of %o into %s", async (result, kind) => {
    await expect(run(deps({ wrapUpModel: model(result).wrapUpModel }), request(teen()))).resolves.toEqual({
      kind,
    });
  });

  it("writes the memo in English when the person wrote in English", async () => {
    const { wrapUpModel, inputs } = model();
    await run(
      deps({ wrapUpModel }),
      request(teen(), [{ role: "user", content: "I'm in eighth grade and my teacher yelled at me" }]),
    );
    expect(inputs[0]?.language).toBe("en");
  });

  it("falls back to the in-memory limits when the shared store fails", async () => {
    const fallbackRateLimits = limits();
    const rateLimits: RateLimitStore = { consume: vi.fn(async () => Promise.reject(new Error("down"))) };
    await run(deps({ rateLimits, fallbackRateLimits }), request(teen()));
    expect(fallbackRateLimits.checks[0]).toEqual({ key: "wrap:c1", windows: [{ seconds: 3600, max: 5 }] });
  });
});

describe("the kill switch (03 §11)", () => {
  it("rests without calling the model", async () => {
    const { wrapUpModel, inputs } = model();
    const d = deps({ wrapUpModel, flags: { killSwitchOn: () => true } });
    expect(await run(d, request(teen()))).toEqual({ kind: "resting" });
    expect(inputs).toHaveLength(0);
  });
});
