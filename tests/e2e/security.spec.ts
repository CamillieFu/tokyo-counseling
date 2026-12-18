import { expect, test, type Page } from "@playwright/test";
import { say, stubNeutralSite } from "./helpers";

// Security headers (05 §7, 06 §12 "CSP and headers"), on the production build the image runs.

const PAGES = ["/", "/about?lang=en", "/privacy"];

function violations(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) seen.push(message.text());
  });
  return seen;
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

test("nothing the app does trips the policy: every page, and a conversation", async ({ page }) => {
  const seen = violations(page);
  for (const path of PAGES) await page.goto(path);
  await page.goto("/");
  await say(page, "こんにちは");
  expect(seen).toEqual([]);
});
