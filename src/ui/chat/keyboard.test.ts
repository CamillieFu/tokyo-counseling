import { describe, expect, it } from "vitest";
import { isImeKeyEvent } from "@/ui/chat/keyboard";

describe("isImeKeyEvent", () => {
  it("is true while an IME is converting, including Safari's keyCode 229 after composition ends", () => {
    expect(isImeKeyEvent({ isComposing: true, keyCode: 13 })).toBe(true);
    expect(isImeKeyEvent({ isComposing: false, keyCode: 229 })).toBe(true);
  });

  it("is false for an ordinary Enter or Esc", () => {
    expect(isImeKeyEvent({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeKeyEvent({ isComposing: false, keyCode: 27 })).toBe(false);
  });
});
