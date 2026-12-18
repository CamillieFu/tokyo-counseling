import { NextRequest, NextResponse } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Runs the proxy, returning the policy sent to the browser and the one handed to the render. */
function run() {
  const next = vi.spyOn(NextResponse, "next");
  const response = proxy(new NextRequest("http://localhost/"));
  const handed = next.mock.calls[0]?.[0]?.request?.headers;
  return {
    sent: response.headers.get("content-security-policy") ?? "",
    rendered: handed instanceof Headers ? handed.get("content-security-policy") : null,
  };
}

describe("the proxy", () => {
  it("sends the page a nonce policy, and hands the render the same one (which stamps the scripts)", () => {
    const { sent, rendered } = run();
    expect(sent).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(rendered).toBe(sent);
  });

  it("uses a new nonce for every request", () => {
    expect(run().sent).not.toBe(run().sent);
  });

  it("is strict outside development", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(run().sent).not.toContain("unsafe-eval");
    vi.stubEnv("NODE_ENV", "development");
    expect(run().sent).toContain("unsafe-eval");
  });
});
