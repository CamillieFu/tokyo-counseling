import { describe, expect, it } from "vitest";
import {
  CARD_AFTER,
  PACE,
  demoAt,
  demoScript,
  eased,
  segments,
  titleLines,
  type DemoTurn,
} from "@/ui/landing/timing";

describe("the count-up easing", () => {
  it("starts at zero and lands exactly on the value", () => {
    expect(eased(779, 0)).toBe(0);
    expect(eased(779, 1)).toBe(779);
  });

  it("is already most of the way there halfway through (ease out)", () => {
    expect(eased(100, 0.5)).toBe(88);
  });

  it("clamps progress outside 0 to 1, so a late frame never overshoots", () => {
    expect(eased(40, 1.7)).toBe(40);
    expect(eased(40, -0.2)).toBe(0);
  });
});

const turns: DemoTurn[] = [
  { who: "you", text: "眠れない" },
  { who: "hidamari", text: "しんどいね" },
  { who: "you", text: "消えたい" },
  { who: "hidamari", text: "聞かせて" },
];
const script = demoScript(turns);
const at = (t: number) => demoAt(script, turns, t);
function beat(index: number) {
  const found = script.beats[index];
  if (!found) throw new Error(`no beat ${index}`);
  return found;
}

describe("the demo's timeline", () => {
  it("starts empty", () => {
    expect(at(0)).toEqual({
      shown: [false, false, false, false],
      chars: [4, 0, 4, 0],
      typing: null,
      card: false,
    });
  });

  it("shows the person's message whole, at once", () => {
    const frame = at(PACE.start);
    expect(frame.shown[0]).toBe(true);
    expect(frame.chars[0]).toBe(4);
  });

  it("has Hidamari type first, then stream its reply one character at a time", () => {
    const reply = beat(1);
    const typing = at(reply.at);
    expect(typing.typing).toBe(1);
    expect(typing.chars[1]).toBe(0);
    const midway = at(reply.streamAt + PACE.perChar * 2);
    expect(midway.typing).toBeNull();
    expect(midway.chars[1]).toBe(2);
  });

  it("brings the card in after the crisis message and before the reply starts", () => {
    const crisis = beat(CARD_AFTER - 1);
    const reply = beat(CARD_AFTER);
    expect(script.cardAt).toBeGreaterThan(crisis.at);
    expect(script.cardAt).toBeLessThan(reply.at);
    expect(at(script.cardAt - 1).card).toBe(false);
    expect(at(script.cardAt).card).toBe(true);
  });

  it("at the end (and with reduced motion, always) is the whole conversation", () => {
    expect(at(Number.POSITIVE_INFINITY)).toEqual({
      shown: [true, true, true, true],
      chars: [4, 5, 4, 4],
      typing: null,
      card: true,
    });
  });

  it("never shows the card from the start, even for a conversation that ends before the crisis turn", () => {
    const short: DemoTurn[] = [{ who: "you", text: "hi" }];
    const shortScript = demoScript(short);
    expect(demoAt(shortScript, short, 0).card).toBe(false);
  });

  it("rests before looping", () => {
    const last = beat(3);
    expect(script.length - (last.streamAt + 4 * PACE.perChar)).toBeGreaterThanOrEqual(PACE.rest);
  });
});

describe("the highlighted part of a reply, while it streams", () => {
  const text = "That's a lot. Feelings can shift. Tell me more?";
  const shift = "Feelings can shift.";

  it("splits plain, highlighted and plain", () => {
    expect(segments(text, shift, Infinity).map((part) => [part.text, part.shift])).toEqual([
      ["That's a lot. ", false],
      [shift, true],
      [" Tell me more?", false],
    ]);
  });

  it("lays out every character from the start, so the bubble never changes size", () => {
    for (const chars of [0, 5, 20, 100]) {
      expect(
        segments(text, shift, chars)
          .map((part) => part.visible + part.hidden)
          .join(""),
      ).toBe(text);
    }
  });

  it("reveals across the parts in order", () => {
    const parts = segments(text, shift, 16);
    expect(parts.map((part) => part.visible)).toEqual(["That's a lot. ", "Fe", ""]);
  });

  it("counts Japanese characters as characters", () => {
    expect(segments("気持ちは変わる", undefined, 3)[0]?.visible).toBe("気持ち");
  });

  it("leaves a reply without a highlight (or with one it doesn't contain) as one plain part", () => {
    expect(segments("hello", undefined, 2)).toHaveLength(1);
    expect(segments("hello", "absent", 2)).toEqual([
      { text: "hello", shift: false, visible: "he", hidden: "llo" },
    ]);
  });
});

describe("the written-in title", () => {
  const word = (w: { chars: readonly { char: string }[] }) => w.chars.map((c) => c.char).join("");

  it("keeps English words whole, so a line never breaks mid-word", () => {
    const lines = titleLines("Make asking for help\na smaller step.");
    expect(lines.map((line) => line.map(word))).toEqual([
      ["Make", "asking", "for", "help"],
      ["a", "smaller", "step."],
    ]);
    expect(lines.flat().every((w) => w.keepTogether)).toBe(true);
  });

  it("lets Japanese break between characters", () => {
    expect(titleLines("助けを求めることを、")[0]?.[0]?.keepTogether).toBe(false);
  });

  it("numbers every character across lines, so the writing runs on without a pause", () => {
    const ats = titleLines("ab cd\nef")
      .flat()
      .flatMap((w) => w.chars.map((c) => c.at));
    expect(ats).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
