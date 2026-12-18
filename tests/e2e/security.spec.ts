import { expect, test, type Page } from "@playwright/test";
import { say, stubNeutralSite } from "./helpers";

// Security headers (05 §7, 06 §12 "CSP and headers"), on the production build the image runs.

const PAGES = ["/", "/about?lang=en", "/privacy"];

/** Records every CSP violation the page reports, from before its first script runs. */
async function watchViolations(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { cspViolations: seen });
    document.addEventListener("securitypolicyviolation", (event) =>
      seen.push(`${event.violatedDirective} ${event.blockedURI}`),
    );
  });
  return () => page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations);
}

test.beforeEach(async ({ page }) => {
  await stubNeutralSite(page);
});

for (const path of PAGES) {
  test(`${path} sends a nonce CSP that every script carries, and the fixed headers`, async ({ page }) => {
    const response = await page.goto(path);
    const headers = response?.headers() ?? {};
    const nonce = /'nonce-([^']+)'/.exec(headers["content-security-policy"] ?? "")?.[1];
    expect(nonce, "a nonce in the CSP").toBeTruthy();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["strict-transport-security"]).toContain("max-age=");
    expect(headers["referrer-policy"]).toBe("no-referrer");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    const scriptNonces = await page
      .locator("script")
      .evaluateAll((scripts) => scripts.map((script) => (script as HTMLScriptElement).nonce));
    expect(scriptNonces.length).toBeGreaterThan(0);
    expect(scriptNonces.every((value) => value === nonce)).toBe(true);
  });
}

test("a fresh nonce on every response", async ({ page }) => {
  const first = (await page.goto("/"))?.headers()["content-security-policy"];
  const second = (await page.goto("/"))?.headers()["content-security-policy"];
  expect(first).not.toBe(second);
});

test("the API carries the fixed headers too", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["strict-transport-security"]).toContain("max-age=");
});

test("the production policy has no development loosening", async ({ page }) => {
  const policy = (await page.goto("/"))?.headers()["content-security-policy"] ?? "";
  expect(policy).not.toContain("unsafe-eval");
  expect(policy).toMatch(/style-src 'self' 'nonce-[^']+'(;|$)/);
  const unnoncedStyles = await page
    .locator("style")
    .evaluateAll((styles) => styles.filter((style) => !(style as HTMLStyleElement).nonce).length);
  expect(unnoncedStyles).toBe(0);
});

test("a page that doesn't exist, under any path, still gets the policy", async ({ page }) => {
  for (const path of ["/nope", "/api/nope"]) {
    const response = await page.goto(path);
    expect(response?.headers()["content-security-policy"], path).toMatch(/'nonce-/);
  }
});

test("nothing the app does trips the policy: every page, and a conversation", async ({ page }) => {
  const violations = await watchViolations(page);
  for (const path of PAGES) {
    await page.goto(path);
    expect(await violations(), path).toEqual([]);
  }
  await page.goto("/");
  await say(page, "こんにちは");
  expect(await violations()).toEqual([]);
});

test("injected HTML can't run script, and the watcher reports it (so an empty list above means something)", async ({
  page,
}) => {
  const violations = await watchViolations(page);
  await page.goto("/");
  // The XSS shape a CSP exists for: markup with an inline handler. (A script element created by code
  // that's already running is trusted under 'strict-dynamic', by design.)
  await page.evaluate(() => {
    const box = document.createElement("div");
    box.innerHTML = '<img src="/nope" onerror="window.injected = true">';
    document.body.append(box);
  });
  await expect.poll(async () => (await violations()).some((v) => v.startsWith("script-src-attr"))).toBe(true);
  expect(await page.evaluate(() => "injected" in window)).toBe(false);
});
