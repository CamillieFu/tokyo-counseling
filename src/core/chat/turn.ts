import type { ChatMessage, ConversationMode } from "@/core/contracts/chat";
import type { ConversationState } from "@/core/conversation/state";
import { crisisRules } from "@/core/safety/crisis-rules";
import {
  compileRules,
  detect,
  type CompiledRuleSet,
  type CrisisCategory,
  type Signal,
} from "@/core/safety/rules";
import { isLikelyEnglish, JAPANESE_SCRIPT } from "@/core/support/resource";

// Pure rules for one chat turn (03 §4): what the server detects, and what the model is allowed to see.

/** The most recent messages sent to the model; every message is still scanned for signals (03 §11). */
export const MAX_MODEL_MESSAGES = 30;

/** Compiled once per process; compiling validates the rule set, so a broken rule fails at startup. */
export const CRISIS_RULES: CompiledRuleSet = compileRules(crisisRules);

/**
 * Signals from **every** user message in the request, not just the latest (03 §4 step 3): a flag
 * raised three messages ago still counts even if the token was lost.
 */
export function detectSignals(
  messages: readonly ChatMessage[],
  rules: CompiledRuleSet = CRISIS_RULES,
): Signal[] {
  const signals = new Set<Signal>();
  for (const message of messages) {
    if (message.role !== "user") continue;
    for (const signal of detect(message.content, rules).signals) signals.add(signal);
  }
  return [...signals].sort();
}

export type ModelMessage = { role: "user" | "assistant"; content: string };

/**
 * What the reply model sees (03 §4, A10): the last `MAX_MODEL_MESSAGES` messages, **then** assistant
 * messages without a valid server signature are dropped (a forged reply can't steer Claude) and the
 * user messages left adjacent are joined, always starting with a user message. Windowing first means
 * dropping replies can't merge more than the window's own user messages into one.
 */
export function messagesForModel(
  messages: readonly ChatMessage[],
  isSigned: (message: ChatMessage & { role: "assistant" }) => boolean,
): ModelMessage[] {
  const kept: ModelMessage[] = [];
  for (const message of messages.slice(-MAX_MODEL_MESSAGES)) {
    if (message.role === "assistant" && !isSigned(message)) continue;
    const previous = kept.at(-1);
    if (previous?.role === "user" && message.role === "user") {
      previous.content = `${previous.content}\n\n${message.content}`;
    } else {
      kept.push({ role: message.role, content: message.content });
    }
  }
  return kept[0]?.role === "assistant" ? kept.slice(1) : kept;
}

/** Phase 1 has no sign-in, so a conversation is anonymous unless teen mode is on (FR13.1). */
export function modeOf(state: ConversationState): ConversationMode {
  return state.teen ? "teen" : "anonymous";
}

/**
 * The calm line shown when the reply model declines (03 §4 step 9): never a raw error. The apology is
 * ours ("I couldn't reply well"), so nobody reads it as their own failure to explain.
 */
export const REFUSAL_LINE = {
  ja: "うまく返せなくてごめんね。話してくれてありがとう。いま話せる場所を、画面に出しておくね。",
  en: "I'm sorry, I couldn't find the right words. Thank you for telling me. I've put places you can talk to right now on your screen.",
} as const;

/** How many recent user messages decide the language, so a one-word "yes" or "ok" doesn't flip it. */
export const LANGUAGE_LOOKBACK = 3;

/**
 * The reply's language (FR2): the latest user message that clearly shows one, looking back a few
 * messages. Japanese script means Japanese; two or more Latin words mean English; default Japanese.
 */
export function replyLanguage(messages: readonly ChatMessage[]): "ja" | "en" {
  const recent = messages.filter((message) => message.role === "user").slice(-LANGUAGE_LOOKBACK);
  for (const message of recent.reverse()) {
    if (JAPANESE_SCRIPT.test(message.content)) return "ja";
    if (isLikelyEnglish(message.content)) return "en";
  }
  return "ja";
}

/** English contacts (FR5): the screen is English, or any recent message is written in English. */
export function wantsEnglishContacts(locale: "ja" | "en", messages: readonly ChatMessage[]): boolean {
  if (locale === "en") return true;
  return messages
    .filter((message) => message.role === "user")
    .slice(-LANGUAGE_LOOKBACK)
    .some((message) => isLikelyEnglish(message.content));
}

/**
 * The card speaks to a helper (FR5.1) when someone else is at risk, unless there's immediate danger.
 * The rules can't tell whose 死にたい it is (「友達が死にたいって」 also flags self-harm), so the
 * helper's wording covers both people rather than guessing; immediate danger keeps the direct card.
 */
export function concernsSomeoneElse(flags: readonly CrisisCategory[]): boolean {
  return flags.includes("other_at_risk") && !flags.includes("danger");
}
