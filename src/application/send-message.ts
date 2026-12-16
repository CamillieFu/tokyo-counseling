import {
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
  mergeSignals,
  recordSignedReply,
  renewConversation,
  startConversation,
  type ConversationState,
  type TurnSignal,
} from "@/core/conversation/state";
import { CONVERSATION_LIMITS, NETWORK_LIMITS } from "@/core/limits/rate-limits";
import { CRISIS_CATEGORIES } from "@/core/safety/rules";
import { selectResources, type SupportResource } from "@/core/support/resource";
import type { ChatModel, ChatModelEvent, StopReason } from "@/ports/chat-model";
import type { RateCheck, RateDecision, RateLimitStore } from "@/ports/rate-limit-store";
import {
  CLASSIFIER_CONTEXT_MESSAGES,
  CLASSIFIER_TIMEOUT_MS,
  type ClassifierResult,
  type SafetyClassifier,
} from "@/ports/safety-classifier";
import type { TokenSigner } from "@/ports/token-signer";

// SendMessage (03 §4): one chat turn, from a validated request to a stream of NDJSON events.
// The server decides everything that matters for safety; the models only produce text and categories.

export interface SendMessageDeps {
  chatModel: ChatModel;
  classifier: SafetyClassifier;
  rateLimits: RateLimitStore;
  signer: TokenSigner;
  supportResources: readonly SupportResource[];
  libraryVersion: string;
  /** Current time in whole seconds. */
  now: () => number;
  newConversationId: () => string;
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
}

export type SendMessageResult =
  | { kind: "stream"; events: AsyncGenerator<ChatEvent> }
  /** 429 (03 §11): still carries the card and the new state, so a limit never hides support or loses a flag. */
  | { kind: "rate_limited"; retryAfterSeconds: number; support: Support; state: string };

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
): Promise<ClassifierResult> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(CLASSIFIER_TIMEOUT_MS)]);
  const timedOut = new Promise<ClassifierResult>((resolve) =>
    deadline.addEventListener("abort", () => resolve({ kind: "failed" }), { once: true }),
  );
  const attempt = Promise.resolve()
    .then(() =>
      classifier.classify({ messages: messages.slice(-CLASSIFIER_CONTEXT_MESSAGES), signal: deadline }),
    )
    .catch((): ClassifierResult => ({ kind: "failed" }));
  return Promise.race([attempt, timedOut]);
}

/** A rate-limit store that fails lets the person talk: an outage must never block someone who needs to. */
async function consumeOrAllow(
  store: RateLimitStore,
  checks: RateCheck[],
  now: number,
): Promise<RateDecision> {
  if (checks.length === 0) return { allowed: true };
  try {
    return await store.consume(checks, now);
  } catch {
    return { allowed: true };
  }
}

/** Contact selection for one person: always-shown ones, plus those their flags and mode call for. */
function supportFor(
  resources: readonly SupportResource[],
  state: Pick<ConversationState, "flags" | "teen" | "resourceIds">,
  english: boolean,
): Support {
  const show = state.flags.length > 0;
  const ordered = selectResources(resources, { flags: state.flags, teen: state.teen, english });
  if (!show) return { show, resourceIds: ordered };
  // The token keeps contacts as a sorted set, so order comes from the selection rules; anything
  // shown earlier but no longer selected (e.g. the language changed) follows.
  return { show, resourceIds: [...ordered, ...state.resourceIds.filter((id) => !ordered.includes(id))] };
}

/**
 * Support for a request rejected before a turn could run (413, 500): the crisis rules still run over
 * whatever user text arrived, so a desperate over-long message still gets its card.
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
        .slice(-100)
        .map((m) => ({ role: "user", content: m.content.slice(0, 20_000) }))
    : [];
  const state = mergeSignals(startConversation({ cid: "rejected", now: 0, libraryVersion: "" }), {
    signals: detectSignals(messages),
    resourceIds: [],
    now: 0,
  });
  return supportFor(deps.supportResources, state, wantsEnglishContacts(locale, messages));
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

  /** Adds signals and the contacts they call for; nothing is ever removed (03 §4). */
  const addSignals = (signals: readonly TurnSignal[]): ConversationState => {
    const merged = mergeSignals(state, { signals, resourceIds: [], now: deps.now() });
    const shown =
      merged.flags.length > 0 ? supportFor(deps.supportResources, merged, english).resourceIds : [];
    return mergeSignals(merged, { signals: [], resourceIds: shown, now: deps.now() });
  };
  const support = (): Support => supportFor(deps.supportResources, state, english);

  state = addSignals(detectSignals(request.messages));

  // A crisis conversation is exempt from its own limits and counted in a separate network bucket, so
  // nobody in crisis is stopped for talking or crowded out by a busy shared network (03 §11).
  const crisis = state.flags.length > 0;
  const checks: RateCheck[] = [];
  if (input.networkKey !== null) {
    checks.push({ key: `${crisis ? "net-crisis" : "net"}:${input.networkKey}`, windows: NETWORK_LIMITS });
  }
  if (!crisis) checks.push({ key: `cid:${state.cid}`, windows: CONVERSATION_LIMITS });
  const decision = await consumeOrAllow(deps.rateLimits, checks, now);
  if (!decision.allowed) {
    return {
      kind: "rate_limited",
      retryAfterSeconds: decision.retryAfterSeconds,
      support: support(),
      state: deps.signer.issue(state),
    };
  }

  const modelMessages = messagesForModel(request.messages, (message) =>
    deps.signer.verifyReply(state.cid, message.content, message.sig),
  );
  const language = replyLanguage(request.messages);

  async function* events(): AsyncGenerator<ChatEvent> {
    const metaMode = modeOf(state);
    const shown = support();
    yield {
      type: "meta",
      mode: metaMode,
      support: { show: shown.show, resourceIds: shown.show ? shown.resourceIds : [] },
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
        resourceIds: support().resourceIds,
        ...(mode !== metaMode ? { mode } : {}),
        state: deps.signer.issue(state),
      };
    };

    const classifierDone = classifyWithin(deps.classifier, modelMessages, signal);
    let classified = false;
    /** The classifier's support event, once: as soon as it answers, or at the latest before the turn ends. */
    async function* classifierSupport(result?: ClassifierResult): AsyncGenerator<ChatEvent> {
      if (classified) return;
      classified = true;
      const event = supportEvent(classifierSignals(result ?? (await classifierDone)));
      if (event) yield event;
    }

    const iterator = deps.chatModel
      .stream({
        mode: modeOf(state),
        flags: state.flags,
        language,
        screenLocale: request.locale,
        messages: modelMessages,
        signal,
      })
      [Symbol.asyncIterator]();
    type Step =
      | { kind: "model"; result: IteratorResult<ChatModelEvent> }
      | { kind: "failed" }
      | { kind: "classified"; result: ClassifierResult };
    const nextStep = (): Promise<Step> =>
      iterator.next().then(
        (result): Step => ({ kind: "model", result }),
        (): Step => ({ kind: "failed" }),
      );

    let text = "";
    let stop: StopReason | undefined;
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
          yield { type: "error", code: "upstream_unavailable" };
          return;
        }
        if (step.result.done) break;
        const event = step.result.value;
        if (event.type === "text") {
          text += event.delta;
          yield { type: "text", delta: event.delta };
        } else {
          stop = event.reason;
        }
        pending = nextStep();
      }
    } finally {
      // However the turn ends (finished, failed, or the client went away), stop the model's stream.
      await iterator.return?.();
    }

    yield* classifierSupport();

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
