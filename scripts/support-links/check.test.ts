import { describe, expect, it, vi } from "vitest";
import { BROWSER_USER_AGENT, checkLink, mapPerHost, visibleText } from "./check";

const link = { url: "https://www.example.jp/help", expectedDomain: "example.jp", expectedText: "#9110" };

function page(body: string, { status = 200, url = "" } = {}) {
  const response = new Response(body, { status });
  Object.defineProperty(response, "url", { value: url });
  return response;
}

function deps(...responses: (Response | Error | string)[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) {
    if (response instanceof Response) fetch.mockResolvedValueOnce(response);
    else fetch.mockRejectedValueOnce(response);
  }
  return { fetch, sleep: vi.fn(async () => {}) };
}

describe("visibleText", () => {
  it("keeps what a reader or screen reader gets, and drops scripts, styles, comments and furigana", () => {
    const html = `<style>.a{}</style><script>var n="#9110"</script><!-- #9110 -->
      <p>子<ruby><rb>供</rb><rt>ども</rt></ruby>の相談 &amp; ＃９１１０&#x756A;&#30058;&nbsp;&bogus;</p>
      <img src="x.svg" alt="電話相談は0120-279-889"><a href="tel:0120078310">call</a>`;
    expect(visibleText(html)).toBe("子供の相談 & #9110番番 &bogus; 電話相談は0120-279-889 0120078310 call");
  });

  it("handles furigana tags with attributes, single-quoted attributes and out-of-range entities", () => {
    const html = `<p>子<rt class="r">こ</rt>供</p><img alt='0120-99-7777'><a href='tel:189'>x</a>&#x110000;`;
    expect(visibleText(html)).toBe("子供 0120-99-7777 189 x&#x110000;");
  });

  it("doesn't find a number that only appears inside a script", () => {
    expect(visibleText('<script>const tel = "189";</script><p>閉鎖しました</p>')).not.toContain("189");
  });
});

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

  it("fails hard, without retrying, on a redirect to another site such as a parked domain", async () => {
    const d = deps(page("#9110", { url: "https://parking.example.com/" }));
    await expect(checkLink(link, d)).resolves.toEqual({
      ok: false,
      severity: "hard",
      reason: "ended on parking.example.com, not example.jp",
    });
    expect(d.fetch).toHaveBeenCalledTimes(1);
  });

  it("fails hard on a page that no longer shows the expected text, such as a suspension notice", async () => {
    const d = deps(page("<p>受付休止のお知らせ</p>"));
    await expect(checkLink(link, d)).resolves.toEqual({
      ok: false,
      severity: "hard",
      reason: 'page no longer shows "#9110"',
    });
  });

  it("fails hard on a 404", async () => {
    const d = deps(page("", { status: 404 }));
    await expect(checkLink(link, d)).resolves.toEqual({ ok: false, severity: "hard", reason: "HTTP 404" });
  });

  it.each([403, 429, 503])("treats HTTP %i as soft, retrying twice with backoff", async (status) => {
    const d = deps(page("", { status }), page("", { status }), page("", { status }));
    await expect(checkLink(link, d)).resolves.toEqual({
      ok: false,
      severity: "soft",
      reason: `HTTP ${status}`,
    });
    expect(d.fetch).toHaveBeenCalledTimes(3);
    expect(d.sleep.mock.calls).toEqual([[1_000], [2_000]]);
  });

  it("recovers when a retry succeeds after a network error", async () => {
    const d = deps(new Error("ECONNRESET"), page("#9110"));
    await expect(checkLink(link, d)).resolves.toMatchObject({ ok: true });
    expect(d.fetch).toHaveBeenCalledTimes(2);
  });

  it("fails hard when the domain no longer exists, without retrying", async () => {
    const gone = new TypeError("fetch failed", {
      cause: Object.assign(new Error("getaddrinfo"), { code: "ENOTFOUND" }),
    });
    const d = deps(gone);
    await expect(checkLink(link, d)).resolves.toEqual({
      ok: false,
      severity: "hard",
      reason: "request failed: fetch failed (ENOTFOUND)",
    });
    expect(d.fetch).toHaveBeenCalledTimes(1);
  });

  it("treats a page body that fails mid-read as soft instead of crashing the run", async () => {
    const broken = page("");
    Object.defineProperty(broken, "text", { value: () => Promise.reject(new Error("aborted")) });
    const d = deps(broken, page("#9110"));
    await expect(checkLink(link, d)).resolves.toMatchObject({ ok: true });
  });

  it("reports a request that keeps failing as soft, even when what's thrown isn't an Error", async () => {
    const d = deps(new Error("timeout"), new Error("timeout"), "socket hang up");
    await expect(checkLink(link, d)).resolves.toEqual({
      ok: false,
      severity: "soft",
      reason: "request failed: socket hang up",
    });
  });
});

describe("mapPerHost", () => {
  it("keeps result order and never runs more than the limit against one host at once", async () => {
    const item = (url: string) => ({ link: { ...link, url } });
    const items = [
      item("https://a.jp/1"),
      item("https://a.jp/2"),
      item("https://a.jp/3"),
      item("https://b.jp/1"),
    ];
    const inFlight = new Map<string, number>();
    let maxForA = 0;
    const results = await mapPerHost(items, 2, async ({ link: { url } }) => {
      const host = new URL(url).hostname;
      inFlight.set(host, (inFlight.get(host) ?? 0) + 1);
      maxForA = Math.max(maxForA, inFlight.get("a.jp") ?? 0);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight.set(host, (inFlight.get(host) ?? 0) - 1);
      return url;
    });
    expect(results).toEqual(items.map((entry) => entry.link.url));
    expect(maxForA).toBe(2);
  });
});
