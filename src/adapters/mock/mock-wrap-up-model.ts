import { fitMemo } from "@/core/chat/kimochi-memo";
import type { WrapUpModel } from "@/ports/wrap-up-model";

// Local stand-in for the wrap-up (05 §1), refused in production with the other mocks (ADR 0008).
// It builds the memo from the person's own recent words, so it always reads as theirs. Triggers in
// any message: [mock:refusal], [mock:error].

const OPENING = { ja: "今日のきもちメモ", en: "My feelings note for today" } as const;

export function createMockWrapUpModel(): WrapUpModel {
  return {
    async kimochiMemo({ messages, language, signal }) {
      if (signal.aborted) return { kind: "failed" };
      const said = messages.filter((message) => message.role === "user").map((message) => message.content);
      if (said.some((text) => text.includes("[mock:refusal]"))) return { kind: "refused" };
      if (said.some((text) => text.includes("[mock:error]"))) return { kind: "failed" };
      const lines = [OPENING[language], ...said.slice(-3).map((text) => `・${text.replace(/\s+/g, " ")}`)];
      const memo = fitMemo(lines.join("\n"));
      return memo ? { kind: "ok", kimochiMemo: memo } : { kind: "failed" };
    },
  };
}
