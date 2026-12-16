import type { ChatMessage, ConversationMode } from "@/core/contracts/chat";
import type { ConversationState } from "@/core/conversation/state";
import { crisisRules } from "@/core/safety/crisis-rules";
import { compileRules, detect, type CompiledRuleSet, type Signal } from "@/core/safety/rules";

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
 * What the reply model sees (03 §4, A10): assistant messages without a valid server signature are
 * dropped (a forged reply can't steer Claude), user messages left adjacent by a drop are joined, and
 * only the last `MAX_MODEL_MESSAGES` are kept, always starting with a user message.
 */
export function messagesForModel(
  messages: readonly ChatMessage[],
  isSigned: (message: ChatMessage & { role: "assistant" }) => boolean,
): ModelMessage[] {
  const kept: ModelMessage[] = [];
  for (const message of messages) {
    if (message.role === "assistant" && !isSigned(message)) continue;
    const previous = kept.at(-1);
    if (previous?.role === "user" && message.role === "user") {
      previous.content = `${previous.content}\n\n${message.content}`;
    } else {
      kept.push({ role: message.role, content: message.content });
    }
  }
  const recent = kept.slice(-MAX_MODEL_MESSAGES);
  return recent[0]?.role === "assistant" ? recent.slice(1) : recent;
}

/** Phase 1 has no sign-in, so a conversation is anonymous unless teen mode is on (FR13.1). */
export function modeOf(state: ConversationState): ConversationMode {
  return state.teen ? "teen" : "anonymous";
}

/** The calm line shown when the reply model declines (03 §4 step 9): never a raw error. */
export const REFUSAL_LINE = {
  ja: "ごめんね、うまく言葉にできなかった。でも、話してくれてありがとう。いま話せる場所をここに出しておくね。",
  en: "I'm sorry, I couldn't find the right words. Thank you for telling me. I've put places you can talk to right now here.",
} as const;
