import { KIMOCHI_MEMO_MAX_CHARS } from "@/core/contracts/chat";
import type { CrisisCategory } from "@/core/safety/rules";

// Rules for the きもちメモ that don't need a model (FR13.6, FR5.2): fitting it to its limit, and what the
// screen must add around it when the conversation was flagged.

const ELLIPSIS = "…";

/**
 * Fits a memo to `max` UTF-16 units (the limit the response schema checks): trimmed; a little over is
 * cut at the last line or sentence end in its second half, otherwise just before the limit with "…".
 * Never splits a character in two. Empty → undefined.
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

/**
 * What the memo screen adds when the conversation was flagged (FR13.11, FR5.2): `danger` leads with
 * 110/119; any other flag points to the people they can talk to. Either way the memo is treated as
 * private (no screenshot advice, copying demoted), since a flagged teen may not want it found.
 */
export type MemoCare = "danger" | "support";

export function memoCare(flags: readonly CrisisCategory[]): MemoCare | undefined {
  if (flags.includes("danger")) return "danger";
  return flags.length > 0 ? "support" : undefined;
}
