// The landing page's motion maths, kept free of React and the browser so it can be tested.

/** The demo's support card comes after this many turns (the crisis message), before the reply. */
export const CARD_AFTER = 3;

/** Ease out: fast at first, settling gently on the value. `progress` runs 0 to 1 and is clamped. */
export function eased(value: number, progress: number): number {
  return Math.round(value * (1 - (1 - Math.min(1, Math.max(0, progress))) ** 3));
}

// ── The demo conversation, as a timeline ────────────────────────────────────────────────────────────

export interface DemoTurn {
  who: "you" | "hidamari";
  text: string;
}

/** Pauses, in milliseconds. Hidamari "types" first, then its reply streams in like the real one. */
export const PACE = {
  start: 600,
  afterYou: 1_000,
  typing: 900,
  perChar: 28,
  afterReply: 1_100,
  beforeCard: 500,
  afterCard: 700,
  rest: 4_500,
} as const;

interface Beat {
  /** When this turn appears (for Hidamari: when its typing dots appear). */
  at: number;
  /** When its text starts streaming (the same as `at` for the person's messages). */
  streamAt: number;
}

export interface DemoScript {
  beats: readonly Beat[];
  /** When the support card slides in. */
  cardAt: number;
  /** One full loop, rest included. */
  length: number;
}

/** Lays the conversation out on a timeline: when each turn, its typing and the card happen. */
export function demoScript(turns: readonly DemoTurn[]): DemoScript {
  const beats: Beat[] = [];
  let cardAt = Number.NaN;
  let cursor = PACE.start;
  turns.forEach((turn, index) => {
    if (index === CARD_AFTER) {
      cursor += PACE.beforeCard - PACE.afterYou;
      cardAt = cursor;
      cursor += PACE.afterCard;
    }
    if (turn.who === "you") {
      beats.push({ at: cursor, streamAt: cursor });
      cursor += PACE.afterYou;
    } else {
      beats.push({ at: cursor, streamAt: cursor + PACE.typing });
      cursor += PACE.typing + [...turn.text].length * PACE.perChar + PACE.afterReply;
    }
  });
  // A conversation too short to reach the crisis message gets the card at its end, never from the start.
  return { beats, cardAt: Number.isNaN(cardAt) ? cursor : cardAt, length: cursor + PACE.rest };
}

export interface DemoFrame {
  /** Per turn: whether it's on screen at all. */
  shown: readonly boolean[];
  /** Per turn: how many characters are visible (all of them for the person's messages). */
  chars: readonly number[];
  /** The turn whose typing dots are showing, if any. */
  typing: number | null;
  card: boolean;
}

/** The demo at time `t` (ms into the loop). `Infinity` gives the finished conversation. */
export function demoAt(script: DemoScript, turns: readonly DemoTurn[], t: number): DemoFrame {
  const shown = script.beats.map((beat) => t >= beat.at);
  const chars = turns.map((turn, index) => {
    const length = [...turn.text].length;
    const beat = script.beats[index];
    if (!beat || turn.who === "you") return length;
    return Math.max(0, Math.min(length, Math.floor((t - beat.streamAt) / PACE.perChar)));
  });
  const typing = script.beats.findIndex(
    (beat, index) => turns[index]?.who === "hidamari" && t >= beat.at && t < beat.streamAt,
  );
  return { shown, chars, typing: typing < 0 ? null : typing, card: t >= script.cardAt };
}

// ── Highlighting "feelings can shift", even mid-stream ──────────────────────────────────────────────

export interface Segment {
  text: string;
  shift: boolean;
  /** Visible while streaming; the rest is laid out but transparent, so the bubble never changes size. */
  visible: string;
  hidden: string;
}

/** Splits a reply into plain and highlighted parts, with the first `chars` characters visible. */
export function segments(text: string, shift: string | undefined, chars: number): Segment[] {
  const at = shift ? text.indexOf(shift) : -1;
  const parts =
    !shift || at < 0
      ? [{ text, shift: false }]
      : [
          { text: text.slice(0, at), shift: false },
          { text: shift, shift: true },
          { text: text.slice(at + shift.length), shift: false },
        ];
  let left = chars;
  return parts
    .filter((part) => part.text.length > 0)
    .map((part) => {
      const letters = [...part.text];
      const take = Math.max(0, Math.min(letters.length, left));
      left -= take;
      return { ...part, visible: letters.slice(0, take).join(""), hidden: letters.slice(take).join("") };
    });
}

// ── The hero title, written in ──────────────────────────────────────────────────────────────────────

export interface TitleWord {
  /** Each character with its place in the whole title, which sets when it appears. */
  chars: readonly { char: string; at: number }[];
  /** A Latin word that must not break across lines; Japanese may break between any characters. */
  keepTogether: boolean;
}

/** Splits a title into lines of words (spaces between words stay ordinary, breakable spaces). */
export function titleLines(title: string): TitleWord[][] {
  let at = 0;
  return title.split("\n").map((line) =>
    line
      .split(" ")
      .filter((word) => word.length > 0)
      .map((word) => ({
        chars: [...word].map((char) => ({ char, at: at++ })),
        keepTogether: /[A-Za-z]/.test(word),
      })),
  );
}
