import { describe, expect, it, vi } from "vitest";
import { createPolledRuntimeFlags, ssmReader } from "@/adapters/aws/ssm-runtime-flags";

const never = () => undefined;
const noop = () => undefined;

describe("the kill switch from SSM", () => {
  it("is off until a read says static, and follows each later read", async () => {
    let value = "off";
    const flags = createPolledRuntimeFlags(async () => value, noop, never);
    await flags.refresh();
    expect(flags.killSwitchOn()).toBe(false);
    value = "static\n";
    await flags.refresh();
    expect(flags.killSwitchOn()).toBe(true);
    value = "off";
    await flags.refresh();
    expect(flags.killSwitchOn()).toBe(false);
  });

  it("keeps the last value when a read fails, either way", async () => {
    let fail = false;
    const failed = vi.fn();
    const flags = createPolledRuntimeFlags(
      async () => {
        if (fail) throw new Error("SSM down");
        return "static";
      },
      failed,
      never,
    );
    await flags.refresh();
    fail = true;
    await flags.refresh();
    expect(flags.killSwitchOn()).toBe(true);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it("polls on the schedule it's given", async () => {
    let poll: () => void = () => undefined;
    const read = vi.fn(async () => "off");
    createPolledRuntimeFlags(read, noop, (next) => {
      poll = next;
    });
    poll();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  });

  it("ignores a slow read that finishes after a newer one", async () => {
    const answers: ((value: string) => void)[] = [];
    const flags = createPolledRuntimeFlags(
      () => new Promise<string>((resolve) => answers.push(resolve)),
      noop,
      never,
    );
    const newer = flags.refresh();
    answers[1]?.("static");
    await newer;
    answers[0]?.("off");
    await Promise.resolve();
    expect(flags.killSwitchOn()).toBe(true);
  });

  it("reads the parameter's value through the SSM client", async () => {
    const send = vi.fn(async (_command: { input: unknown }) => ({ Parameter: { Value: "static" } }));
    await expect(ssmReader("/hidamari/kill-switch", { send } as never)()).resolves.toBe("static");
    expect(send.mock.calls[0]?.[0]).toMatchObject({ input: { Name: "/hidamari/kill-switch" } });
  });
});
