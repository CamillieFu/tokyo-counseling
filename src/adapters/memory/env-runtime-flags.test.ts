import { describe, expect, it } from "vitest";
import { createEnvRuntimeFlags } from "@/adapters/memory/env-runtime-flags";

describe("the local kill switch", () => {
  it("is on only for KILL_SWITCH=static", () => {
    expect(createEnvRuntimeFlags("static").killSwitchOn()).toBe(true);
    expect(createEnvRuntimeFlags(undefined).killSwitchOn()).toBe(false);
    expect(createEnvRuntimeFlags("on").killSwitchOn()).toBe(false);
  });
});
