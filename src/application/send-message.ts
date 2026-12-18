import { CODE_CUTOFF_LINE, fenceGuard } from "@/core/chat/code-fence";
import {
  concernsSomeoneElse,
  detectSignals,
  messagesForModel,
  modeOf,
  REFUSAL_LINE,
  replyLanguage,
  wantsEnglishContacts,
  type ModelMessage,
} from "@/core/chat/turn";
import type { ChatEvent, ChatMessage, ChatRequest, Locale } from "@/core/contracts/chat";
import {
  isExpired,
  isOngoing,
  mergeSignals,
  recordSignedReply,
  renewConversation,
  startConversation,
  type ConversationState,
  type TurnSignal,
} from "@/core/conversation/state";
import { CONVERSATION_LIMITS, NETWORK_LIMITS, SLOWDOWN_LIMITS } from "@/core/limits/rate-limits";
import { CRISIS_CATEGORIES } from "@/core/safety/rules";
import { admissionFor, type Priority } from "@/core/spend/budget";
import { everyContact, isGentle, selectResources, type SupportResource } from "@/core/support/resource";
import {
  ReplyRefusedError,
  type CallBudget,
  type ChatModel,
  type ChatModelEvent,
  type StopReason,
} from "@/ports/chat-model";
import { consumeWithFallback } from "@/application/rate-limiting";
import type { RateCheck, RateLimitStore } from "@/ports/rate-limit-store";
import {
  CLASSIFIER_CONTEXT_MESSAGES,
  CLASSIFIER_TIMEOUT_MS,
  type ClassifierResult,
  type SafetyClassifier,
} from "@/ports/safety-classifier";
import type { Metrics } from "@/ports/metrics";
import type { RuntimeFlags } from "@/ports/runtime-flags";
import type { SpendStatus } from "@/ports/spend-status";
import type { TokenSigner } from "@/ports/token-signer";

// SendMessage (03 §4): one chat turn, from a validated request to a stream of NDJSON events.
// The server decides everything that matters for safety; the models only produce text and categories.

export interface SendMessageDeps {
  chatModel: ChatModel;
  classifier: SafetyClassifier;
  rateLimits: RateLimitStore;
  /** In-process counters used, at half the limits, when `rateLimits` fails. */
  fallbackRateLimits: RateLimitStore;
  signer: TokenSigner;
  /** How much of today's AI budget is used, for the gradual slowdown (06 §8). */
  spend: SpendStatus;
  flags: RuntimeFlags;
  metrics: Metrics;
  supportResources: readonly SupportResource[];
  libraryVersion: string;
  /** Current time in whole seconds. */
  now: () => number;
  newConversationId: () => string;
  /** How long the reply may go without a new chunk before the turn ends with `upstream_unavailable`. */
  modelStallMs?: number;
}

/** A reply silent this long has stalled; real chunks arrive every few hundred milliseconds. */
export const MODEL_STALL_MS = 30_000;

/** The network bucket for callers whose network can't be identified. */
export const UNKNOWN_NETWORK = "unknown";

/** How long to wait for a model stream to close before letting it finish in the background. */
const CLOSE_WAIT_MS = 1_000;

async function closeWithin(iterator: AsyncIterator<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const closed = Promise.resolve()
    .then(() => iterator.return?.())
    .then(
      () => undefined,
      () => undefined,
    );
  const waited = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)));
  await Promise.race([closed, waited]);
  clearTimeout(timer);
}

export interface SendMessageInput {
  request: ChatRequest;
  /**
   * The hashed network key (IPv4, or IPv6 /64), never the raw address; null when the network can't
   * be identified, which skips the network limit rather than putting everyone in one bucket.
   */
  networkKey: string | null;
  /** Aborted when the person disconnects: cancels the reply and the classifier. */
  signal: AbortSignal;
}

export interface Support {
  show: boolean;
  resourceIds: string[];
  /** The concern is someone the person knows (FR5.1). */
  forSomeoneElse?: true;
  /** A passive wish to disappear: the gentle card (FR5). */
  gentle?: true;
}

export type SendMessageResult =
  | { kind: "stream"; events: AsyncGenerator<ChatEvent> }
  /** 429 (03 §11): still carries the card and the new state, so a limit never hides support or loses a flag. */
  | { kind: "rate_limited"; retryAfterSeconds: number; support: Support; state: string }
  /** The day's AI budget is used up for this kind of request: Hidamari rests, every contact shown (06 §8). */
  | { kind: "resting"; support: Support; state: string }
  /** The kill switch is on (03 §11): no reply for anyone, every contact shown. */
  | { kind: "paused"; support: Support; state: string };

/** Every contact for the person's language and age, the ones already chosen for them first (06 §8). */
function everyContactFor(
  resources: readonly SupportResource[],
  state: Pick<ConversationState, "flags" | "teen" | "resourceIds">,
  english: boolean,
): Support {
  const chosen = supportFor(resources, state, english);
  const all = everyContact(resources, { teen: state.teen, english });
  return {
    ...chosen,
    show: true,
    resourceIds: [...new Set([...chosen.resourceIds, ...all])],
  };
}

const KNOWN_CATEGORIES: ReadonlySet<string> = new Set(CRISIS_CATEGORIES);

/** The classifier's raw answer, as signals our code trusts: unknown categories are ignored. */
export function classifierSignals(result: ClassifierResult): TurnSignal[] {
  switch (result.kind) {
    case "ok": {
      const known = result.categories.filter((c): c is TurnSignal => KNOWN_CATEGORIES.has(c));
      return result.minorLikely ? [...known, "minor_likely"] : known;
    }
    case "refused":
      return ["self_harm"]; // a refusal is a safety signal (06 §5)
    case "failed":
      return [];
  }
}

/** Never longer than the budget, never throws (even synchronously): a broken classifier means rules-only. */
function classifyWithin(
  classifier: SafetyClassifier,
  messages: readonly ModelMessage[],
  signal: AbortSignal,
  budget: CallBudget,
): Promise<ClassifierResult> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(CLASSIFIER_TIMEOUT_MS)]);
  const timedOut = new Promise<ClassifierResult>((resolve) =>
    deadline.addEventListener("abort", () => resolve({ kind: "failed" }), { once: true }),
  );
  const attempt = Promise.resolve()
    .then(() =>
      classifier.classify({
        messages: messages.slice(-CLASSIFIER_CONTEXT_MESSAGES),
        signal: deadline,
        budget,
      }),
    )
    .catch((): ClassifierResult => ({ kind: "failed" }));
  return Promise.race([attempt, timedOut]);
}

export { halved } from "@/application/rate-limiting";

/** Contact selection for one person: always-shown ones, plus those their flags and mode call for. */
function supportFor(
  resources: readonly SupportResource[],
  state: Pick<ConversationState, "flags" | "teen" | "resourceIds">,
  english: boolean,
): Support {
  const show = state.flags.length > 0;
  const gentle = isGentle(state.flags, state.teen);
  const ordered = selectResources(resources, { flags: state.flags, teen: state.teen, english, gentle });
  if (!show) return { show, resourceIds: ordered };
  // The token keeps contacts as a sorted set, so order comes from the selection rules; anything
  // shown earlier but no longer selected (e.g. the language changed) follows.
  return {
    show,
    resourceIds: [...ordered, ...state.resourceIds.filter((id) => !ordered.includes(id))],
    ...(concernsSomeoneElse(state.flags) ? { forSomeoneElse: true as const } : {}),
    ...(gentle ? { gentle: true as const } : {}),
  };
}

/** How much of a rejected request's text the crisis rules scan: enough to catch a crisis, cheap to run. */
const REJECTED_SCAN = { messages: 3, characters: 4_000 } as const;

/**
 * Support for a request rejected before a turn could run (413, 500). The card always shows (a long
 * message is often someone reaching out), and the crisis rules run over the last few user messages
 * that arrived, capped so a hostile body can't turn this into a way to stall the server.
 */
export function supportForRejectedRequest(
  deps: Pick<SendMessageDeps, "supportResources">,
  body: unknown,
  locale: Locale,
): Support {
  const raw = (body as { messages?: unknown } | null)?.messages;
  const messages: ChatMessage[] = Array.isArray(raw)
    ? raw
        .filter(
          (m): m is { role: "user"; content: string } =>
            (m as { role?: unknown } | null)?.role === "user" &&
            typeof (m as { content?: unknown }).content === "string",
        )
        .slice(-REJECTED_SCAN.messages)
        .map((m) => ({ role: "user", content: m.content.slice(0, REJECTED_SCAN.characters) }))
    : [];
  const state = mergeSignals(startConversation({ cid: "rejected", now: 0, libraryVersion: "" }), {
    signals: detectSignals(messages),
    resourceIds: [],
    now: 0,
  });
  return { ...supportFor(deps.supportResources, state, wantsEnglishContacts(locale, messages)), show: true };
}

export async function sendMessage(
  deps: SendMessageDeps,
  input: SendMessageInput,
): Promise<SendMessageResult> {
  const { request, signal } = input;
  const now = deps.now();
  const english = wantsEnglishContacts(request.locale, request.messages);

  const fromToken = deps.signer.read(request.state);
  const fresh = () => ({ cid: deps.newConversationId(), now, libraryVersion: deps.libraryVersion });
  let state: ConversationState;
  if (!fromToken) state = startConversation(fresh());
  else if (isExpired(fromToken, now)) state = renewConversation(fromToken, fresh());
  else state = fromToken;
  // From the token as it arrived: merging this turn's signals refreshes its time (06 §3).
  const ongoing = isOngoing(state, now);

  /** Adds signals and the contacts they call for; nothing is ever removed (03 §4). */
  const addSignals = (signals: readonly TurnSignal[]): ConversationState => {
    const merged = mergeSignals(state, { signals, resourceIds: [], now: deps.now() });
    const shown =
      merged.flags.length > 0 ? supportFor(deps.supportResources, merged, english).resourceIds : [];
    return mergeSignals(merged, { signals: [], resourceIds: shown, now: deps.now() });
  };
  const support = (): Support => supportFor(deps.supportResources, state, english);

  state = addSignals(detectSignals(request.messages));

  // The kill switch (03 §11): no model at all, not even the safety check; every contact instead.
  if (deps.flags.killSwitchOn()) {
    return {
      kind: "paused",
      support: everyContactFor(deps.supportResources, state, english),
      state: deps.signer.issue(state),
    };
  }

  // A crisis conversation is exempt from its own limits and counted in a separate network bucket, so
  // nobody in crisis is stopped for talking or crowded out by a busy shared network (03 §11).
  const crisis = state.flags.length > 0;
  const checks: RateCheck[] = [];
  if (input.networkKey !== null) {
    checks.push({ key: `${crisis ? "net-crisis" : "net"}:${input.networkKey}`, windows: NETWORK_LIMITS });
  }
  if (!crisis) checks.push({ key: `cid:${state.cid}`, windows: CONVERSATION_LIMITS });
  const decision = await consumeWithFallback(deps, checks, now);
  if (!decision.allowed) {
    return {
      kind: "rate_limited",
      retryAfterSeconds: decision.retryAfterSeconds,
      // The card always shows on a 429: a busy network may be what stopped this person, before the
      // classifier could see an indirect crisis (03 §11: limits never block safety).
      support: { ...support(), show: true },
      state: deps.signer.issue(state),
    };
  }

  const modelMessages = messagesForModel(request.messages, (message) =>
    deps.signer.verifyReply(state.cid, message.content, message.sig),
  );
  // An unknown network shares one bucket for the reserve's network caps, so a missing address can't
  // reset them (each conversation's own cap still holds). Slowdowns go per conversation instead: one
  // bucket of 4 a minute would stop everyone behind a misconfigured proxy.
  const network = input.networkKey ?? UNKNOWN_NETWORK;
  const slowdownKey = (scope: string) =>
    input.networkKey === null ? `${scope}:${state.cid}` : `${scope}:net:${input.networkKey}`;
  const budgetFor = (priority: Priority): CallBudget => ({
    priority,
    conversationId: state.cid,
    networkKey: network,
  });
  const slowedDown = (retryAfterSeconds: number): SendMessageResult => ({
    kind: "rate_limited",
    retryAfterSeconds,
    support: { ...support(), show: true },
    state: deps.signer.issue(state),
  });

  // The gradual slowdown (06 §8): as the day's budget runs low, new conversations slow down first, then
  // rest; ongoing ones later; a crisis conversation never does (it can use the reserve).
  let priority: Priority = crisis ? "crisis" : ongoing ? "ongoing" : "new";
  const admission = admissionFor(deps.spend.shareUsedToday(), priority);
  let screened: ClassifierResult | undefined;
  if (admission === "rest") {
    const restingPage = (): SendMessageResult => ({
      kind: "resting",
      support: everyContactFor(deps.supportResources, state, english),
      state: deps.signer.issue(state),
    });
    // Messages to a resting page are slowed per network, so they can't use up the safety check's share;
    // one past the limit gets the same resting page and every contact, just without a check (06 §8).
    const slowed = await consumeWithFallback(
      deps,
      [{ key: slowdownKey("rest"), windows: SLOWDOWN_LIMITS }],
      now,
    );
    if (!slowed.allowed) return restingPage();
    // The safety check still runs (from its own share of the reserve): a crisis in words the rules
    // don't catch must still reach the reserve, not a resting page. It goes as crisis for the gate's
    // rate and concurrency limits, so a busy instance can't skip it.
    screened = await classifyWithin(deps.classifier, modelMessages, signal, budgetFor("crisis"));
    state = addSignals(classifierSignals(screened));
    if (state.flags.length === 0) return restingPage();
    priority = "crisis";
  }
  if (admission === "throttle") {
    // A new conversation is slowed per network, so dropping the token doesn't start a fresh allowance
    // (except on an unknown network, slowed per conversation; `network_unknown` is the alarm for that).
    const key = priority === "new" ? slowdownKey("slow") : `slow:${state.cid}`;
    const slow = await consumeWithFallback(deps, [{ key, windows: SLOWDOWN_LIMITS }], now);
    if (!slow.allowed) return slowedDown(slow.retryAfterSeconds);
  }
  const budget = budgetFor(priority);

  const language = replyLanguage(request.messages);

  async function* events(): AsyncGenerator<ChatEvent> {
    const metaMode = modeOf(state);
    const shown = support();
    yield {
      type: "meta",
      mode: metaMode,
      support: shown.show ? shown : { show: false, resourceIds: [] },
      state: deps.signer.issue(state),
    };

    /** A `support` event when new signals change what's shown; nothing if they add nothing. */
    const supportEvent = (signals: readonly TurnSignal[]): ChatEvent | undefined => {
      const next = addSignals(signals);
      const changed =
        next.teen !== state.teen ||
        next.flags.length !== state.flags.length ||
        next.resourceIds.length !== state.resourceIds.length;
      state = next;
      if (!changed) return undefined;
      const mode = modeOf(state);
      return {
        type: "support",
        // Contacts only when the card should show: teen mode switching on by itself isn't a crisis.
        resourceIds: support().show ? support().resourceIds : [],
        ...(support().forSomeoneElse ? { forSomeoneElse: true as const } : {}),
        ...(support().gentle ? { gentle: true as const } : {}),
        ...(mode !== metaMode ? { mode } : {}),
        state: deps.signer.issue(state),
      };
    };

    // The classifier keeps the request's signal and its own 2 s deadline: it's still awaited after the
    // reply's stream closes, so aborting it with the stream would lose a card about to arrive.
    const classifierDone = screened
      ? Promise.resolve(screened)
      : classifyWithin(deps.classifier, modelMessages, signal, budget);
    // The reply's request is aborted when the turn ends for any reason (finished, stalled, failed, the
    // person left), not only when the browser disconnects.
    const upstream = new AbortController();
    const turnSignal = AbortSignal.any([signal, upstream.signal]);
    let classified = false;
    /** The classifier's support event, once: as soon as it answers, or at the latest before the turn ends. */
    async function* classifierSupport(result?: ClassifierResult): AsyncGenerator<ChatEvent> {
      if (classified) return;
      classified = true;
      const event = supportEvent(classifierSignals(result ?? (await classifierDone)));
      if (event) yield event;
    }

    const openReply = (replyBudget: CallBudget) =>
      deps.chatModel
        .stream({
          mode: modeOf(state),
          flags: state.flags,
          language,
          screenLocale: request.locale,
          messages: modelMessages,
          signal: turnSignal,
          budget: replyBudget,
        })
        [Symbol.asyncIterator]();
    let iterator = openReply(budget);
    let retriedAsCrisis = false;
    type Step =
      | { kind: "model"; result: IteratorResult<ChatModelEvent> }
      | { kind: "failed"; refused?: ReplyRefusedError["reason"] }
      | { kind: "classified"; result: ClassifierResult };
    const stallMs = deps.modelStallMs ?? MODEL_STALL_MS;
    /**
     * The model's next event, or `failed` when it errors, stalls past `stallMs`, or the person leaves:
     * never waits on a model that ignores its abort signal.
     */
    const nextStep = (): Promise<Step> =>
      new Promise<Step>((resolve) => {
        const settle = (step: Step) => {
          clearTimeout(timer);
          signal.removeEventListener("abort", onAbort);
          resolve(step);
        };
        const onAbort = () => settle({ kind: "failed" });
        const timer = setTimeout(() => settle({ kind: "failed" }), stallMs);
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort, { once: true });
        iterator.next().then(
          (result) => settle({ kind: "model", result }),
          (error: unknown) =>
            settle(
              error instanceof ReplyRefusedError
                ? { kind: "failed", refused: error.reason }
                : { kind: "failed" },
            ),
        );
      });

    let text = "";
    let stop: StopReason | undefined;
    const fence = fenceGuard();
    const crisisTurn = state.flags.length > 0;
    let cutForCode = false;
    let pending = nextStep();
    try {
      for (;;) {
        // The card goes out the moment the classifier answers, even before the reply's first word.
        const step: Step = classified
          ? await pending
          : await Promise.race([
              pending,
              classifierDone.then((result): Step => ({ kind: "classified", result })),
            ]);
        if (step.kind === "classified") {
          yield* classifierSupport(step.result);
          continue;
        }
        if (step.kind === "failed") {
          if (signal.aborted) return; // the person left; nobody is listening
          yield* classifierSupport();
          if (step.refused && budget.priority !== "crisis" && state.flags.length > 0 && !retriedAsCrisis) {
            // The classifier found a crisis the rules missed, after the reply was refused as an ordinary
            // one: try once more as a crisis reply, which may use the reserve and the crisis share.
            retriedAsCrisis = true;
            await closeWithin(iterator, CLOSE_WAIT_MS);
            iterator = openReply(budgetFor("crisis"));
            pending = nextStep();
            continue;
          }
          if (step.refused === "budget") {
            // The budget, not the connection: every contact, and calm words that don't invite retries.
            const every = everyContactFor(deps.supportResources, state, english);
            yield {
              type: "support",
              resourceIds: every.resourceIds,
              ...(every.forSomeoneElse ? { forSomeoneElse: true as const } : {}),
              ...(every.gentle ? { gentle: true as const } : {}),
              state: deps.signer.issue(state),
            };
            yield { type: "error", code: state.flags.length > 0 ? "resting_crisis" : "resting" };
            return;
          }
          yield { type: "error", code: "upstream_unavailable" };
          return;
        }
        if (step.result.done) break;
        const event = step.result.value;
        if (event.type === "text") {
          // Never on a flagged conversation: a crisis reply is never cut, whatever it contains.
          const { show, cut } = crisisTurn ? { show: event.delta, cut: false } : fence.push(event.delta);
          if (show) {
            text += show;
            yield { type: "text", delta: show };
          }
          if (cut) {
            cutForCode = true;
            deps.metrics.count("reply_code_cut", {});
            break;
          }
        } else {
          stop = event.reason;
        }
        pending = nextStep();
      }
    } finally {
      // However the turn ends (finished, failed, or the client went away), stop the model's stream.
      // Never let closing it fail the turn or hang it: a reply that finished stays finished.
      upstream.abort();
      await closeWithin(iterator, CLOSE_WAIT_MS);
    }

    yield* classifierSupport();

    if (cutForCode) {
      // A code block, despite the principle: ended there with a calm line, never signed, so it's never
      // sent back to the model as something it said.
      yield { type: "text", delta: `${text ? "\n\n" : ""}${CODE_CUTOFF_LINE[language]}` };
      yield { type: "done", state: deps.signer.issue(state) };
      return;
    }
    const held = fence.flush();
    if (held) {
      text += held;
      yield { type: "text", delta: held };
    }

    if (stop === "refusal") {
      // Treated as a crisis signal, with a calm line, never a raw error and never a retry elsewhere (03 §4 step 9).
      const event = supportEvent(["self_harm"]);
      if (event) yield event;
      yield { type: "text", delta: `${text ? "\n\n" : ""}${REFUSAL_LINE[language]}` };
      yield { type: "done", state: deps.signer.issue(state) };
      return;
    }
    if (stop === "end_turn") {
      state = recordSignedReply(state, deps.now());
      yield { type: "done", sig: deps.signer.signReply(state.cid, text), state: deps.signer.issue(state) };
      return;
    }
    // Cut off by max_tokens (or a stream that ended without saying why): shown, marked, never signed (06 §3).
    yield { type: "done", cutOff: true, state: deps.signer.issue(state) };
  }

  return { kind: "stream", events: events() };
}
