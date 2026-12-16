import { detectSignals, messagesForModel, modeOf, REFUSAL_LINE, type ModelMessage } from "@/core/chat/turn";
import type { ChatEvent, ChatRequest } from "@/core/contracts/chat";
import {
  isExpired,
  mergeSignals,
  recordSignedReply,
  startConversation,
  type ConversationState,
  type TurnSignal,
} from "@/core/conversation/state";
import { CONVERSATION_LIMITS, NETWORK_LIMITS } from "@/core/limits/rate-limits";
import { CRISIS_CATEGORIES } from "@/core/safety/rules";
import {
  isLikelyEnglish,
  selectResources,
  wantsEnglishContacts,
  type SupportResource,
} from "@/core/support/resource";
import type { ChatModel, StopReason } from "@/ports/chat-model";
import type { RateLimitStore } from "@/ports/rate-limit-store";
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
  /** The hashed network key (IPv4, or IPv6 /64), never the raw address. */
  networkKey: string;
  /** The request's abort signal: a disconnect cancels the reply and the classifier. */
  signal: AbortSignal;
}

export type SendMessageResult =
  | { kind: "stream"; events: AsyncGenerator<ChatEvent> }
  /** 429 (03 §11): still carries the contacts already shown, so a limit never hides support. */
  | { kind: "rate_limited"; retryAfterSeconds: number; resourceIds: string[] };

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

/** Never longer than the budget, never throws: a slow or broken classifier only means rules-only. */
function classifyWithin(
  classifier: SafetyClassifier,
  messages: readonly ModelMessage[],
  signal: AbortSignal,
): Promise<ClassifierResult> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(CLASSIFIER_TIMEOUT_MS)]);
  const timedOut = new Promise<ClassifierResult>((resolve) =>
    deadline.addEventListener("abort", () => resolve({ kind: "failed" }), { once: true }),
  );
  const attempt = classifier
    .classify({ messages: messages.slice(-CLASSIFIER_CONTEXT_MESSAGES), signal: deadline })
    .catch((): ClassifierResult => ({ kind: "failed" }));
  return Promise.race([attempt, timedOut]);
}

export async function sendMessage(
  deps: SendMessageDeps,
  input: SendMessageInput,
): Promise<SendMessageResult> {
  const { request, signal } = input;
  const now = deps.now();
  const latest = request.messages.at(-1)?.content ?? "";
  const english = wantsEnglishContacts(request.locale, latest);

  const fromToken = deps.signer.read(request.state);
  let state: ConversationState =
    fromToken && !isExpired(fromToken, now)
      ? fromToken
      : startConversation({ cid: deps.newConversationId(), now, libraryVersion: deps.libraryVersion });

  const select = (s: ConversationState): string[] =>
    s.flags.length > 0
      ? selectResources(deps.supportResources, { flags: s.flags, teen: s.teen, english })
      : [];

  /** Adds signals and the contacts they call for; nothing is ever removed (03 §4). */
  const addSignals = (signals: readonly TurnSignal[]): ConversationState => {
    const merged = mergeSignals(state, { signals, resourceIds: [], now: deps.now() });
    return mergeSignals(merged, { signals: [], resourceIds: select(merged), now: deps.now() });
  };

  /**
   * The contacts in display order. The token keeps them as a sorted set, so the order comes from the
   * selection rules; anything shown earlier but no longer selected (e.g. the language changed) follows.
   */
  const inDisplayOrder = (s: ConversationState): string[] => {
    const ordered = select(s);
    return [...ordered, ...s.resourceIds.filter((id) => !ordered.includes(id))];
  };

  state = addSignals(detectSignals(request.messages));

  const network = await deps.rateLimits.consume(`net:${input.networkKey}`, NETWORK_LIMITS, now);
  if (!network.allowed) return rateLimited(network.retryAfterSeconds, inDisplayOrder(state));
  // A conversation with any crisis flag is exempt from its own limits: nobody in crisis is stopped for talking.
  if (state.flags.length === 0) {
    const conversation = await deps.rateLimits.consume(`cid:${state.cid}`, CONVERSATION_LIMITS, now);
    if (!conversation.allowed) return rateLimited(conversation.retryAfterSeconds, inDisplayOrder(state));
  }

  const modelMessages = messagesForModel(request.messages, (message) =>
    deps.signer.verifyReply(state.cid, message.content, message.sig),
  );
  const language = isLikelyEnglish(latest) ? "en" : "ja";

  async function* events(): AsyncGenerator<ChatEvent> {
    const metaMode = modeOf(state);
    yield {
      type: "meta",
      mode: metaMode,
      support: { show: state.flags.length > 0, resourceIds: inDisplayOrder(state) },
      state: deps.signer.issue(state),
    };

    /** A `support` event when new signals change what's shown; nothing if they add nothing. */
    const supportFor = (signals: readonly TurnSignal[]): ChatEvent | undefined => {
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
        resourceIds: inDisplayOrder(state),
        ...(mode !== metaMode ? { mode } : {}),
        state: deps.signer.issue(state),
      };
    };

    let classified: ClassifierResult | undefined;
    let classifierApplied = false;
    const classifierDone = classifyWithin(deps.classifier, modelMessages, signal).then((result) => {
      classified = result;
    });
    const classifierEvent = (): ChatEvent | undefined => {
      if (classified === undefined || classifierApplied) return undefined;
      classifierApplied = true;
      return supportFor(classifierSignals(classified));
    };

    let text = "";
    let stop: StopReason | undefined;
    try {
      for await (const event of deps.chatModel.stream({
        mode: modeOf(state),
        flags: state.flags,
        language,
        messages: modelMessages,
        signal,
      })) {
        const support = classifierEvent();
        if (support) yield support;
        if (event.type === "text") {
          text += event.delta;
          yield { type: "text", delta: event.delta };
        } else {
          stop = event.reason;
        }
      }
    } catch {
      if (signal.aborted) return; // the person left; nobody is listening
      await classifierDone;
      const support = classifierEvent();
      if (support) yield support;
      yield { type: "error", code: "upstream_unavailable" };
      return;
    }

    await classifierDone;
    const support = classifierEvent();
    if (support) yield support;

    if (stop === "refusal") {
      // Treated as a crisis signal, with a calm line, never a raw error and never a retry elsewhere (03 §4 step 9).
      const refusalSupport = supportFor(["self_harm"]);
      if (refusalSupport) yield refusalSupport;
      yield { type: "text", delta: `${text ? "\n\n" : ""}${REFUSAL_LINE[language]}` };
      yield { type: "done", state: deps.signer.issue(state) };
      return;
    }
    if (stop === "end_turn") {
      state = recordSignedReply(state, deps.now());
      yield { type: "done", sig: deps.signer.signReply(state.cid, text), state: deps.signer.issue(state) };
      return;
    }
    // Cut off by max_tokens (or a stream that ended without saying why): shown, but never signed (06 §3).
    yield { type: "done", state: deps.signer.issue(state) };
  }

  return { kind: "stream", events: events() };
}

function rateLimited(retryAfterSeconds: number, resourceIds: string[]): SendMessageResult {
  return { kind: "rate_limited", retryAfterSeconds, resourceIds };
}
