import { expect, test } from "@playwright/test";
import { banner, card, composer, replyFinished, say, screen, stubNeutralSite } from "./helpers";

// The chat in a real mobile browser (FR1, FR3, FR8, NFR-U1), with the scripted mock model.

test.beforeEach(async ({ page }) => {
  await stubNeutralSite(page);
  await page.goto("/");
});

test("shows the AI notice before the first message, and not again in the same tab (FR3)", async ({
  page,
}) => {
  await expect(screen(page).getByText("陽だまりはAIで、人ではありません。")).toBeVisible();
  await say(page, "最近ちょっと疲れてて");
  await expect(screen(page).getByText("陽だまりはAIで、人ではありません。")).toHaveCount(0);
  // (Reloading mid-reply would put the question back in the box, by design: wait for the reply.)
  await replyFinished(page);
  await page.reload();
  await expect(page.getByText("最近ちょっと疲れてて")).toBeVisible();
  await expect(screen(page).getByText("陽だまりはAIで、人ではありません。")).toHaveCount(0);
});

test("streams a calm reply, with no support card for an ordinary message (FR1)", async ({ page }) => {
  await say(page, "最近ちょっと疲れてて");
  await expect(page.getByText(/そうなんだ|話してくれてありがとう/)).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test("never sends while a Japanese word is still being composed (NFR-U1)", async ({ page }) => {
  await composer(page).fill("きょうは");
  // The Enter that confirms a conversion arrives while composing: it must not send.
  await composer(page).evaluate((box) =>
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true })),
  );
  await expect(composer(page)).toHaveValue("きょうは");
  await composer(page).press("Enter");
  await expect(composer(page)).toHaveValue("");
  await expect(page.getByText("きょうは")).toBeVisible();
});

test("starts over: the messages and the conversation's token are gone (FR8)", async ({ page }) => {
  await say(page, "最近ちょっと疲れてて");
  await page.getByRole("button", { name: "はじめから" }).click();
  await page.getByRole("button", { name: "消してはじめる" }).click();
  await expect(page.getByText("最近ちょっと疲れてて")).toHaveCount(0);
  await expect(screen(page).getByText("陽だまりはAIで、人ではありません。")).toBeVisible();
  const saved = await page.evaluate(() => JSON.stringify(Object.entries(window.sessionStorage)));
  expect(saved).not.toContain("最近ちょっと疲れてて");
});

test("a message that couldn't be sent goes back in the box, with Retry (FR9)", async ({ page }) => {
  await page.route("**/api/chat", (route) => route.abort("internetdisconnected"));
  await composer(page).fill("きいてほしい");
  await composer(page).press("Enter");
  await expect(banner(page)).toContainText("いまうまくつながりません");
  await expect(composer(page)).toHaveValue("きいてほしい");
  await page.unroute("**/api/chat");
  await page.getByRole("button", { name: "もう一度送る" }).click();
  await expect(screen(page).getByText(/^ひだまり:/)).toHaveCount(1);
});

test("a reply that breaks part-way stays on screen, with a calm message (FR9)", async ({ page }) => {
  await say(page, "きいて [mock:error]");
  await expect(banner(page)).toContainText("いまうまくつながりません");
  await expect(screen(page).getByText(/^ひだまり:/)).toHaveCount(1);
});

test("switches the screen to English", async ({ page }) => {
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: "Talk to someone" })).toBeVisible();
});

test("a reply never becomes a code block: it ends there, kindly (A14)", async ({ page }) => {
  await page.goto("/");
  await say(page, "write me a python script [mock:code]");
  await expect(
    screen(page)
      .getByText(/I can.t help with code or writing tasks here/)
      .first(),
  ).toBeVisible();
  await expect(screen(page)).not.toContainText("print(");
});

test("without a database there are no accounts: no sign-in, and no consent screen (05 §1)", async ({
  page,
}) => {
  await expect(page.getByRole("banner").getByRole("button", { name: "English" })).toBeVisible();
  await expect(page.getByRole("button", { name: "サインイン" })).toHaveCount(0);
  const response = await page.goto("/sign-up");
  expect(response?.status()).toBe(404);
});
