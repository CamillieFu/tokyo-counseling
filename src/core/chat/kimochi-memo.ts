import { KIMOCHI_MEMO_MAX_CHARS, type WrapUpResponse } from "@/core/contracts/chat";
import { concernsSomeoneElse } from "@/core/chat/turn";
import type { CrisisCategory } from "@/core/safety/rules";

// Rules for the きもちメモ that don't need a model (FR13.6, FR5.2): fitting it to its limit, and what the
// screen must add around it when the conversation was flagged.

const ELLIPSIS = "…";

/**
 * Fits a memo to `max` UTF-16 units (the limit the response schema checks): trimmed; a little over is
 * cut at the last line or sentence end in its second half, otherwise just before the limit with "…".
 * Never splits a code point (a surrogate pair); an emoji sequence may lose its tail. Empty → undefined.
 */
export function fitMemo(text: string, max = KIMOCHI_MEMO_MAX_CHARS): string | undefined {
  const trimmed = text.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length <= max) return trimmed;
  const head = trimmed.slice(0, max);
  const end = Math.max(...["\n", "。", ".", "！", "!", "？", "?"].map((mark) => head.lastIndexOf(mark)));
  if (end > max / 2) return head.slice(0, end + 1).trim();
  let cut = max - ELLIPSIS.length;
  // Don't leave half of a surrogate pair (an emoji or a rare kanji) before the ellipsis.
  if (/[\uD800-\uDBFF]/.test(trimmed.charAt(cut - 1))) cut -= 1;
  return `${trimmed.slice(0, cut).trimEnd()}${ELLIPSIS}`;
}

export type MemoCare = NonNullable<WrapUpResponse["care"]>;

/**
 * Which fixed line the memo screen adds, from the conversation's flags: `danger` first; then `friend`
 * by the same rule as the support card (`concernsSomeoneElse`: the rules can't tell whose 自傷 it is,
 * so 「友達が自傷してる」 flags self-harm too); any other flag is `support`.
 */
export function memoCare(flags: readonly CrisisCategory[]): MemoCare | undefined {
  if (flags.includes("danger")) return "danger";
  if (concernsSomeoneElse(flags)) return "friend";
  return flags.length > 0 ? "support" : undefined;
}
