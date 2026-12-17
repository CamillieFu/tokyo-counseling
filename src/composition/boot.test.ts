import { describe, expect, it, vi } from "vitest";
import { checkAtBoot } from "@/composition/boot";
import { ConfigurationError } from "@/config/environment";

function boot(env: Record<string, string | undefined>, buildRoot: () => unknown) {
  const exit = vi.fn<(code: number) => void>();
  const log = vi.fn<(line: string) => void>();
  checkAtBoot({ env, buildRoot, exit, log });
  return { exit, log };
}

describe("checkAtBoot", () => {
  it("does nothing locally: the root is built on the first request", () => {
    const buildRoot = vi.fn();
    const { exit } = boot({ HIDAMARI_ENV: "local" }, buildRoot);
    expect(buildRoot).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });

  it("builds the root at start in production, and carries on when it's safe", () => {
    const buildRoot = vi.fn();
    const { exit } = boot({ HIDAMARI_ENV: "production" }, buildRoot);
    expect(buildRoot).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
  });

  it("exits when the guard refuses it, saying which settings are wrong but never their values", () => {
    const { exit, log } = boot({}, () => {
      throw new ConfigurationError(["REDIS_URL must use TLS (rediss://)"]);
    });
    expect(exit).toHaveBeenCalledWith(1);
    expect(log.mock.calls[0]?.[0]).toContain("REDIS_URL must use TLS");
  });

  it("exits with a generic line on any other failure, which could carry details", () => {
    const { exit, log } = boot({ HIDAMARI_ENV: "production" }, () => {
      throw new Error("connection string postgres://user:secret@host");
    });
    expect(exit).toHaveBeenCalledWith(1);
    expect(log).toHaveBeenCalledWith("The app could not start.");
  });
});
