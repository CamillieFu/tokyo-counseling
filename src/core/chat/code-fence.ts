// Hidamari doesn't write code (01 FR1): if a reply starts a code block anyway, the server ends it there.

/** A code block's opening fence: at the start of a line (up to three spaces in), as Markdown has it. */
const FENCE = /(^|\n)[ \t]{0,3}(```|~~~)/;
/** A line that could still become a fence: held back until the next chunk shows whether it is one. */
const PARTIAL_FENCE = /(^|\n)[ \t]{0,3}(`{1,2}|~{1,2})?$/;

/** The calm line that replaces a reply's code block: the stress is welcome here, the task isn't. */
export const CODE_CUTOFF_LINE = {
  ja: "ここでは、コードや文章を作るお手伝いはできないんだ。でも、その作業でしんどくなっているなら、よかったら話を聞かせてね。",
  en: "I can't help with code or writing tasks here. But if that work is weighing on you, I'd like to hear about it.",
} as const;

export interface FenceGuard {
  /** The text that can be shown now, and whether a code block started (the reply ends there). */
  push(delta: string): { show: string; cut: boolean };
  /** Whatever was held back, once the reply ends without a code block. */
  flush(): string;
}

/** Passes a streamed reply through until a line opens a code block, even one split across chunks. */
export function fenceGuard(): FenceGuard {
  let held = "";
  return {
    push(delta) {
      const text = held + delta;
      const fence = FENCE.exec(text);
      if (fence) {
        held = "";
        return { show: text.slice(0, fence.index + (fence[1] ?? "").length), cut: true };
      }
      const partial = PARTIAL_FENCE.exec(text);
      // Hold back only a line's start that could still open a fence, never the line break itself.
      held = partial ? text.slice(partial.index + (partial[1] ?? "").length) : "";
      return { show: text.slice(0, text.length - held.length), cut: false };
    },
    flush() {
      const rest = held;
      held = "";
      return rest;
    },
  };
}
