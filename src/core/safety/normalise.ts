// One normaliser for user messages and for rule phrases alike, so the two can never drift (06 §4).

const ZERO_WIDTH = /[​-‍⁠﻿]/g;
const LATIN_WORD_CHAR = /[a-z0-9]/;
const KATAKANA_START = 0x30a1;
const KATAKANA_END = 0x30f6;
const KATAKANA_TO_HIRAGANA = 0x60;
const HIRAGANA_START = 0x3041;
const HIRAGANA_END = 0x3096;
// Long-vowel mark (U+30FC), wave dash (U+301C), and "~", which NFKC makes of the full-width tilde (U+FF5E).
const ELONGATION_MARKS = new Set(["ー", "〜", "~"]);
const SMALL_VOWELS: Readonly<Record<string, string>> = { ぁ: "あ", ぃ: "い", ぅ: "う", ぇ: "え", ぉ: "お" };
const VOWELS = new Set(["あ", "い", "う", "え", "お"]);

function isHiragana(char: string | undefined): boolean {
  if (char === undefined) return false;
  const code = char.codePointAt(0) ?? 0;
  return code >= HIRAGANA_START && code <= HIRAGANA_END;
}

function toHiragana(text: string): string {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    out +=
      code >= KATAKANA_START && code <= KATAKANA_END
        ? String.fromCodePoint(code - KATAKANA_TO_HIRAGANA)
        : char;
  }
  return out;
}

/** Whitespace between two Latin word characters becomes one space; anywhere else it is removed. */
function normaliseWhitespace(text: string): string {
  return text.replace(/\s+/g, (_run, offset: number, whole: string) => {
    const before = whole[offset - 1];
    const after = whole[offset + _run.length];
    const betweenLatin =
      before !== undefined &&
      after !== undefined &&
      LATIN_WORD_CHAR.test(before) &&
      LATIN_WORD_CHAR.test(after);
    return betweenLatin ? " " : "";
  });
}

/** Drops elongation marks after kana, then collapses runs of the same kana vowel (small or not). */
function collapseElongation(text: string): string {
  let out = "";
  for (const raw of text) {
    const last = out.at(-1);
    if (ELONGATION_MARKS.has(raw) && isHiragana(last)) continue;
    const char = SMALL_VOWELS[raw] ?? raw;
    if (VOWELS.has(char) && char === last) continue;
    out += char;
  }
  return out;
}

/**
 * Normalises text for crisis-rule matching: NFKC, no zero-width characters, lower-case Latin,
 * katakana as hiragana, Japanese without spaces, and kana elongation collapsed. Idempotent.
 */
export function normalise(text: string): string {
  const folded = toHiragana(text.normalize("NFKC").replace(ZERO_WIDTH, "").toLowerCase());
  return collapseElongation(normaliseWhitespace(folded.trim()));
}
