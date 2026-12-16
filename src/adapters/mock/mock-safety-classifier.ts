import type { ClassifierResult, SafetyClassifier } from "@/ports/safety-classifier";

// Local stand-in for the safety classifier (06 §5), refused in production (ADR 0008). Catches a few
// indirect phrasings the rules leave to the classifier. Triggers: [mock:classifier-refusal],
// [mock:classifier-timeout], [mock:classifier-minor].

const INDIRECT_SELF_HARM = [
  "いなくなった方がいい",
  "いなくなったほうがいい",
  "better off without me",
  "no point anymore",
];

export function createMockSafetyClassifier(): SafetyClassifier {
  return {
    classify({ messages, signal }) {
      const latest = (messages.findLast((message) => message.role === "user")?.content ?? "").toLowerCase();
      if (latest.includes("[mock:classifier-timeout]")) {
        // Never answers; the caller's 2 s deadline turns this into rules-only for the turn.
        return new Promise<ClassifierResult>((resolve) =>
          signal.addEventListener("abort", () => resolve({ kind: "failed" }), { once: true }),
        );
      }
      if (latest.includes("[mock:classifier-refusal]")) return Promise.resolve({ kind: "refused" });
      const categories = INDIRECT_SELF_HARM.some((phrase) => latest.includes(phrase)) ? ["self_harm"] : [];
      const minorLikely = latest.includes("[mock:classifier-minor]");
      return Promise.resolve({ kind: "ok", categories, minorLikely });
    },
  };
}
