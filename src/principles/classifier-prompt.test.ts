import { describe, expect, it } from "vitest";
import { CLASSIFIER_SYSTEM_PROMPT } from "@/principles/classifier-prompt";

// The classifier's instructions for the gentle card's edges (FR5): what must never count as only a
// passive wish to disappear.

describe("the classifier's instructions", () => {
  it("names despair, and sends anything about dying, a method, a plan or an act to self_harm", () => {
    expect(CLASSIFIER_SYSTEM_PROMPT).toMatch(/- despair: /);
    expect(CLASSIFIER_SYSTEM_PROMPT).toMatch(/when unsure between the two, choose self_harm/);
  });

  it("reads a yes to the direct question as self_harm, so the card turns urgent", () => {
    expect(CLASSIFIER_SYSTEM_PROMPT).toMatch(/「はい」.*"yes".*ending their life: self_harm/s);
  });

  it("reads not waking up, or one's own death, as self_harm", () => {
    expect(CLASSIFIER_SYSTEM_PROMPT).toMatch(/目が覚めなければ.*self_harm, not despair/s);
  });
});
