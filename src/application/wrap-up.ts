import { consumeWithFallback } from "@/application/rate-limiting";
import { UNKNOWN_NETWORK } from "@/application/send-message";
import { messagesForModel, replyLanguage } from "@/core/chat/turn";
import type { WrapUpRequest } from "@/core/contracts/chat";
import { NETWORK_LIMITS, WRAP_UP_LIMITS } from "@/core/limits/rate-limits";
import { admissionFor } from "@/core/spend/budget";
import type { RateLimitStore } from "@/ports/rate-limit-store";
import type { SpendStatus } from "@/ports/spend-status";
import type { TokenSigner } from "@/ports/token-signer";
import type { WrapUpModel } from "@/ports/wrap-up-model";

// WrapUp (03 §4, 04 §5), teen mode: the きもちメモ, written from the conversation and returned to the
// browser. Nothing is saved anywhere (FR13.6); the token isn't changed, since nothing new was said.

export interface WrapUpDeps {
  wrapUpModel: WrapUpModel;
  rateLimits: RateLimitStore;
  fallbackRateLimits: RateLimitStore;
  signer: TokenSigner;
  spend: SpendStatus;
  /** Current time in whole seconds. */
  now: () => number;
}

export interface WrapUpInput {
  request: WrapUpRequest;
  /** The hashed network key, or null when it can't be identified (as for SendMessage). */
  networkKey: string | null;
  signal: AbortSignal;
}

/**
 * `not_available`: not a teen conversation (or no readable token); signed-in and anonymous wrap-ups
 * come with sign-in (phase 2). `unavailable`: the model failed or declined; a calm error, no retry loop.
 */
export type WrapUpResult =
  | { kind: "memo"; kimochiMemo: string; keepPrivate: boolean }
  | { kind: "not_available" }
  | { kind: "rate_limited"; retryAfterSeconds: number }
  | { kind: "resting" }
  | { kind: "unavailable" };

export async function wrapUp(deps: WrapUpDeps, input: WrapUpInput): Promise<WrapUpResult> {
  const now = deps.now();
  // An old token still counts: nothing is issued here, and its teen mode and flags never expire (03 §4).
  const state = deps.signer.read(input.request.state);
  if (!state?.teen) return { kind: "not_available" };

  const checks = [{ key: `wrap:${state.cid}`, windows: WRAP_UP_LIMITS }];
  if (input.networkKey !== null) checks.push({ key: `net:${input.networkKey}`, windows: NETWORK_LIMITS });
  const decision = await consumeWithFallback(deps, checks, now);
  if (!decision.allowed) return { kind: "rate_limited", retryAfterSeconds: decision.retryAfterSeconds };

  const crisis = state.flags.length > 0;
  if (admissionFor(deps.spend.shareUsedToday(), crisis ? "crisis" : "ongoing") === "rest") {
    return { kind: "resting" };
  }

  const result = await deps.wrapUpModel.kimochiMemo({
    messages: messagesForModel(input.request.messages, (message) =>
      deps.signer.verifyReply(state.cid, message.content, message.sig),
    ),
    language: replyLanguage(input.request.messages),
    signal: input.signal,
    budget: {
      priority: crisis ? "crisis" : "ongoing",
      conversationId: state.cid,
      networkKey: input.networkKey ?? UNKNOWN_NETWORK,
    },
  });
  switch (result.kind) {
    case "ok":
      return {
        kind: "memo",
        kimochiMemo: result.kimochiMemo,
        // When an adult at home may be the problem, nothing should be left where they could find it.
        keepPrivate: state.flags.includes("abuse") || state.flags.includes("danger"),
      };
    case "out_of_budget":
      return { kind: "resting" };
    case "refused":
    case "failed":
      return { kind: "unavailable" };
  }
}
