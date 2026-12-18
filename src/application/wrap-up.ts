import { consumeWithFallback } from "@/application/rate-limiting";
import { UNKNOWN_NETWORK } from "@/application/send-message";
import { memoCare, type MemoCare } from "@/core/chat/kimochi-memo";
import { detectSignals, messagesForModel, replyLanguage } from "@/core/chat/turn";
import type { WrapUpRequest } from "@/core/contracts/chat";
import { NETWORK_LIMITS, WRAP_UP_LIMITS } from "@/core/limits/rate-limits";
import { isOngoing, mergeSignals } from "@/core/conversation/state";
import { admissionFor } from "@/core/spend/budget";
import type { RateLimitStore } from "@/ports/rate-limit-store";
import type { RuntimeFlags } from "@/ports/runtime-flags";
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
  flags: RuntimeFlags;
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
  | { kind: "memo"; kimochiMemo: string; care: MemoCare | undefined }
  | { kind: "not_available" }
  | { kind: "rate_limited"; retryAfterSeconds: number }
  | { kind: "resting" }
  | { kind: "paused" }
  | { kind: "unavailable" };

/** How long to wait when the instance is busy: its limits work per minute and ease within seconds. */
const BUSY_RETRY_SECONDS = 30;

export async function wrapUp(deps: WrapUpDeps, input: WrapUpInput): Promise<WrapUpResult> {
  const now = deps.now();
  // An old token still counts: nothing is issued here, and its teen mode and flags never expire (03 §4).
  // It must carry a signed reply, so each one cost a full turn and can't be minted to get summaries.
  const fromToken = deps.signer.read(input.request.state);
  if (!fromToken?.teen || fromToken.signedReplies < 1) return { kind: "not_available" };
  // This turn's own words too, in case the token from the turn that flagged them never arrived.
  const state = mergeSignals(fromToken, {
    signals: detectSignals(input.request.messages),
    resourceIds: [],
    now,
  });

  if (deps.flags.killSwitchOn()) return { kind: "paused" };

  const checks = [{ key: `wrap:${state.cid}`, windows: WRAP_UP_LIMITS }];
  if (input.networkKey !== null) checks.push({ key: `net:${input.networkKey}`, windows: NETWORK_LIMITS });
  const decision = await consumeWithFallback(deps, checks, now);
  if (!decision.allowed) return { kind: "rate_limited", retryAfterSeconds: decision.retryAfterSeconds };

  // Never crisis priority: the memo does no safety work, so it never draws on the crisis reserve, and
  // rests exactly when this conversation would (06 §8). A flagged teen still has the support card.
  // A throttled conversation may still have its memo: wrap-ups are already 10 an hour.
  const priority = isOngoing(fromToken, now) ? "ongoing" : "new";
  if (admissionFor(deps.spend.shareUsedToday(), priority) === "rest") return { kind: "resting" };

  const result = await deps.wrapUpModel.kimochiMemo({
    messages: messagesForModel(input.request.messages, (message) =>
      deps.signer.verifyReply(state.cid, message.content, message.sig),
    ),
    language: replyLanguage(input.request.messages),
    signal: input.signal,
    budget: {
      priority,
      conversationId: state.cid,
      networkKey: input.networkKey ?? UNKNOWN_NETWORK,
    },
  });
  switch (result.kind) {
    case "ok":
      return { kind: "memo", kimochiMemo: result.kimochiMemo, care: memoCare(state.flags) };
    case "out_of_budget":
      return { kind: "resting" };
    case "busy":
      return { kind: "rate_limited", retryAfterSeconds: BUSY_RETRY_SECONDS };
    case "refused":
    case "failed":
      return { kind: "unavailable" };
  }
}
