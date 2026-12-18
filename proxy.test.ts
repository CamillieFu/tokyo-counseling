import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

const run = () => proxy(new NextRequest("http://localhost/"));
const policyOf = (response: Response) => response.headers.get("content-security-policy") ?? "";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the proxy", () => {
  it("sends the page a policy with a nonce, and hands the same policy to the render (which stamps scripts)", () => {
    const response = run();
    expect(policyOf(response)).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(policyOf(response));
  });

  it("uses a new nonce for every request", () => {
    expect(policyOf(run())).not.toBe(policyOf(run()));
  });

  it("is strict outside development", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(policyOf(run())).not.toContain("unsafe-eval");
    vi.stubEnv("NODE_ENV", "development");
    expect(policyOf(run())).toContain("unsafe-eval");
  });
});
