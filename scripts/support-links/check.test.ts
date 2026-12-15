import { describe, expect, it, vi } from "vitest";
import { BROWSER_USER_AGENT, checkLink, normaliseText } from "./check";

const link = { url: "https://www.example.jp/help", expectedDomain: "example.jp", expectedText: "#9110" };

function page(body: string, { status = 200, url = "" } = {}) {
  const response = new Response(body, { status });
  Object.defineProperty(response, "url", { value: url });
  return response;
}

function deps(...responses: (Response | Error)[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) {
    if (response instanceof Error) fetch.mockRejectedValueOnce(response);
    else fetch.mockResolvedValueOnce(response);
  }
  return { fetch, sleep: vi.fn(async () => {}) };
}

describe("checkLink", () => {
  it("passes when the page loads on the expected domain and shows the expected text", async () => {
    const d = deps(page("<p>相談は＃９１１０へ</p>"));
    await expect(checkLink(link, d)).resolves.toEqual({ ok: true, finalUrl: link.url });
    expect(d.fetch.mock.calls[0]?.[1]?.headers).toMatchObject({ "user-agent": BROWSER_USER_AGENT });
  });

  it("follows a redirect to a subdomain of the expected domain", async () => {
    const d = deps(page("#9110", { url: "https://help.example.jp/new" }));
    await expect(checkLink(link, d)).resolves.toEqual({ ok: true, finalUrl: "https://help.example.jp/new" });
  });

  it("fails a redirect to another site, such as a parked domain", async () => {
    const d = deps(
      ...Array.from({ length: 3 }, () => page("#9110", { url: "https://parking.example.com/" })),
    );
    await expect(checkLink(link, d)).resolves.toEqual({
      ok: false,
      reason: "ended on parking.example.com, not example.jp",
    });
  });

  it("fails a page that no longer shows the expected text", async () => {
    const d = deps(page("受付休止"), page("受付休止"), page("受付休止"));
    await expect(checkLink(link, d)).resolves.toEqual({
      ok: false,
      reason: 'page no longer contains "#9110"',
    });
  });

  it("fails a non-200 response after retrying twice with backoff", async () => {
    const d = deps(page("", { status: 404 }), page("", { status: 404 }), page("", { status: 404 }));
    await expect(checkLink(link, d)).resolves.toEqual({ ok: false, reason: "HTTP 404" });
    expect(d.fetch).toHaveBeenCalledTimes(3);
    expect(d.sleep.mock.calls).toEqual([[1_000], [2_000]]);
  });

  it("recovers when a retry succeeds after a network error", async () => {
    const d = deps(new Error("ECONNRESET"), page("#9110"));
    await expect(checkLink(link, d)).resolves.toMatchObject({ ok: true });
    expect(d.fetch).toHaveBeenCalledTimes(2);
  });

  it("reports a request that keeps failing, even when what's thrown isn't an Error", async () => {
    const d = deps(new Error("timeout"), new Error("timeout"));
    d.fetch.mockRejectedValueOnce("socket hang up");
    await expect(checkLink(link, d)).resolves.toEqual({
      ok: false,
      reason: "request failed: socket hang up",
    });
  });
});

describe("normaliseText", () => {
  it("folds full-width characters and collapses whitespace", () => {
    expect(normaliseText("＃９１１０\n  番")).toBe("#9110 番");
  });
});
