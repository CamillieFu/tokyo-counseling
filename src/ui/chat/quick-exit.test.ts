import { afterEach, describe, expect, it, vi } from "vitest";
import { NEUTRAL_URL, quickExit } from "@/ui/chat/quick-exit";

describe("quickExit (FR5.2)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("clears this tab's storage and replaces the page, so Back doesn't return here", () => {
    const clear = vi.fn();
    vi.stubGlobal("window", { sessionStorage: { clear } });
    const replace = vi.fn();
    quickExit({ replace });
    expect(clear).toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith(NEUTRAL_URL);
  });

  it("still leaves when storage is unavailable", () => {
    vi.stubGlobal("window", {
      get sessionStorage() {
        throw new Error("denied");
      },
    });
    const replace = vi.fn();
    quickExit({ replace });
    expect(replace).toHaveBeenCalledWith(NEUTRAL_URL);
  });

  it("goes to a neutral https page", () => {
    expect(NEUTRAL_URL).toMatch(/^https:\/\//);
  });
});
