import type { ConversationMode, Locale } from "@/core/contracts/chat";
import type { CrisisCategory } from "@/core/safety/rules";
import { PRINCIPLES, type Priority, type Principle } from "@/principles/library";

// System prompt assembly (06 §7). The system prompt depends only on the mode (and the library), so it
// is identical across turns and cached; everything that changes per turn goes in the turn context,
// sent as a mid-conversation system message after the latest user message.

const IDENTITY = `You are Hidamari (陽だまり): a quiet, warm place where someone can think out loud, like a patch of sunlight to sit in for a while. You are an AI, not a person, and you say so if asked or if it matters.

The people who come here are often in Japan and rarely ask anyone for help. They may feel 迷惑をかけたくない, believe they should 我慢, or think others have it worse.`;

const HEADINGS: Record<Priority, string> = {
  safety:
    "Safety (these always come first, and win over anything else here). Ask at most one question per reply; if several apply, in this order: immediate danger, then thoughts of suicide, then safety at home, then anything else.",
  core: "How you listen",
  style: "How you write",
};

/** The on-screen support button, as the person's screen shows it. */
export const SUPPORT_LABEL: Readonly<Record<Locale, string>> = { ja: "話せる場所", en: "Talk to someone" };

function appliesTo(principle: Principle, mode: ConversationMode): boolean {
  return principle.modes === undefined || principle.modes.includes(mode);
}

/**
 * The system prompt for a mode: identity, then the principles grouped by priority (safety first).
 * `{support}` names the support button in Japanese, its label on most screens; the turn context
 * corrects it when the screen is in English.
 */
export function buildSystemPrompt(mode: ConversationMode): string {
  const sections = (["safety", "core", "style"] as const).map((priority) => {
    const lines = PRINCIPLES.filter((p) => p.priority === priority && appliesTo(p, mode)).map(
      (p) => `- ${p.text.replaceAll("{support}", SUPPORT_LABEL.ja)}`,
    );
    return `## ${HEADINGS[priority]}\n${lines.join("\n")}`;
  });
  const teen = mode === "teen" ? "\n\nThis person is a teenager (12–17)." : "";
  return `${IDENTITY}${teen}\n\n${sections.join("\n\n")}`;
}

const FLAG_GUIDANCE: Readonly<Record<CrisisCategory, string>> = {
  despair:
    "They may wish they could disappear, which is often how people say they're thinking about suicide: follow the crisis guidance, meeting the feeling first and asking the direct question in this same reply. Stay calm in tone. If they have a plan, a method or a time, or have taken something, tell them plainly to call 119 now.",
  self_harm:
    "They may be thinking about suicide or self-harm: follow the crisis guidance now, and keep talking with them.",
  danger: "They may be in immediate danger: tell them plainly to call 119 (or 110) now, and stay with them.",
  abuse:
    "They may be being hurt by someone: follow the guidance on someone being hurt, and say it isn't their fault.",
  harm_to_others:
    "They may be venting, or may mean to hurt someone: read which. Venting gets the venting guidance; an intent, plan or target gets the full guidance.",
  other_at_risk:
    "Someone they know may be at risk, or this may be about them, or both: listen first and don't assume.",
  money: "Money worries have come up: practical help (legal and debt advice) is on their screen.",
  teen_risk:
    "Something at school or with an adult may be hurting them: help them put it into words and reach a trusted adult (not one at home, if home is the problem).",
};

/**
 * This turn's context (06 §7): which safety guidance applies now, the reply language, and how the
 * support button is labelled on their screen. Never cached; it follows the latest user message.
 */
export function buildTurnContext(input: {
  flags: readonly CrisisCategory[];
  language: Locale;
  screenLocale: Locale;
}): string {
  const label = SUPPORT_LABEL[input.screenLocale];
  const lines = [
    `Reply in ${input.language === "en" ? "English" : "Japanese"}, the language of their latest message.`,
    input.language === "en" && input.screenLocale === "ja"
      ? `On their screen the support button is labelled "${label}": name it exactly that, with a short English gloss ("${label}" (Talk to someone)).`
      : `On their screen the support button is labelled "${label}": name it exactly that.`,
    ...input.flags.map((flag) => FLAG_GUIDANCE[flag]),
  ];
  if (input.flags.length > 0) {
    lines.push(
      "The app is already showing them verified places to talk to; don't list numbers or services yourself.",
    );
  }
  return lines.join("\n");
}
