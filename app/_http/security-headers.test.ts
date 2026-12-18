import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, newNonce, SECURITY_HEADERS } from "./security-headers";

const directives = (policy: string) => new Map(policy.split("; ").map((d) => [d.split(" ")[0], d]));

describe("the content security policy", () => {
  const policy = directives(contentSecurityPolicy("abc", { dev: false }));

  it("runs scripts only with this response's nonce, never inline or eval", () => {
    expect(policy.get("script-src")).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'");
  });

  it("lets a same-origin service worker register despite 'strict-dynamic'", () => {
    expect(policy.get("worker-src")).toBe("worker-src 'self'");
  });

  it("allows nothing from another origin, and can't be framed", () => {
    expect(policy.get("default-src")).toBe("default-src 'self'");
    expect(policy.get("object-src")).toBe("object-src 'none'");
    expect(policy.get("base-uri")).toBe("base-uri 'none'");
    expect(policy.get("frame-ancestors")).toBe("frame-ancestors 'none'");
  });

  it("styles only with the nonce in production", () => {
    expect(policy.get("style-src")).toBe("style-src 'self' 'nonce-abc'");
  });

  it("loosens only what development needs: eval, injected CSS and the reload socket", () => {
    const dev = directives(contentSecurityPolicy("abc", { dev: true }));
    expect(dev.get("script-src")).toContain("'unsafe-eval'");
    expect(dev.get("style-src")).toBe("style-src 'self' 'unsafe-inline'");
    expect(dev.get("connect-src")).toBe("connect-src 'self' ws:");
    expect(policy.get("connect-src")).toBe("connect-src 'self'");
  });
});

describe("the nonce", () => {
  it("is new every time, and carries 128 random bits", () => {
    expect(newNonce()).not.toBe(newNonce());
    expect(atob(newNonce())).toHaveLength(16);
  });
});

describe("the fixed headers", () => {
  it("cover HSTS, referrer, permissions and sniffing", () => {
    expect(SECURITY_HEADERS.map((h) => h.key)).toEqual([
      "Strict-Transport-Security",
      "Referrer-Policy",
      "Permissions-Policy",
      "X-Content-Type-Options",
    ]);
  });
});
