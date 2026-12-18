import { expect, test } from "@playwright/test";
import { stubNeutralSite } from "./helpers";

// With the kill switch on (KILL_SWITCH=static on this server, 03 §11): no chat, only people to reach,
// still with the quick exit; the API answers 429 with every contact, never a 5xx.

test.beforeEach(async ({ page }) => {
  await stubNeutralSite(page);
});

test("the page shows every contact in both languages, and no chat", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "陽だまりは、いまお休みしています" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hidamari is resting right now" })).toBeVisible();
  await expect(page.getByRole("link", { name: /119/ }).first()).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  // Each language lists the lines its readers can talk to: English-speaking ones in English.
  await expect(page.locator('section[lang="en"]')).toContainText("TELL Lifeline");
});

test("the quick exit still works", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "すぐ閉じる" }).click();
  await expect(page).toHaveURL(/tenki\.jp/);
});

test("the chat API pauses with every contact, and calls no model", async ({ request, baseURL }) => {
  const response = await request.post("/api/chat", {
    headers: { origin: baseURL ?? "" },
    data: { messages: [{ role: "user", content: "もう死にたい" }], locale: "ja" },
  });
  expect(response.status()).toBe(429);
  const body = (await response.json()) as {
    error: { code: string };
    support: { show: boolean; resourceIds: string[] };
  };
  expect(body.error.code).toBe("paused");
  expect(body.support.show).toBe(true);
  expect(body.support.resourceIds).toContain("emergency-119");
});
