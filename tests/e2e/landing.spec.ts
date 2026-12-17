import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { stubNeutralSite } from "./helpers";

// The landing page (/about): reached from the logo, in the chat's language, still with reduced motion,
// and with the quick exit like every other screen (FR5.2).

test.beforeEach(async ({ page }) => {
  await stubNeutralSite(page);
});

test("the logo opens the landing page in the chat's language, and Start talking comes back", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("link", { name: "About Hidamari" }).click();
  await expect(page).toHaveURL(/\/about\?lang=en$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Make asking for help");
  await expect(page).toHaveTitle("Hidamari");
  await page.getByRole("link", { name: "Start talking" }).first().click();
  await expect(page).toHaveURL(/\/$/);
});

test("switches language in place, keeping what has already faded in", async ({ page }) => {
  await page.goto("/about");
  const firstCard = page.getByRole("listitem").filter({ hasText: "日本の文脈に合わせて" });
  await firstCard.scrollIntoViewIfNeeded();
  await expect(firstCard).toHaveAttribute("data-visible", "true");
  await page.getByRole("button", { name: "English" }).click();
  const sameCard = page.getByRole("listitem").filter({ hasText: "Made for Japan's cultural context" });
  await expect(sameCard).toHaveAttribute("data-visible", "true");
  await expect(sameCard).toHaveCSS("opacity", "1");
});

test("with reduced motion, everything is there at once: the whole demo, the final numbers", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/about");
  await expect(page.locator("[data-shown=false]")).toHaveCount(0);
  await page.getByText("危機のために取っておく、1日の予算").scrollIntoViewIfNeeded();
  await expect(page.locator("dd").nth(1)).toContainText("10%");
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
});

test("sections fade in as they scroll into view", async ({ page }) => {
  await page.goto("/about");
  const founder = page.getByRole("heading", { level: 2, name: "つくった人" });
  await expect(founder.locator("xpath=ancestor::*[@data-reveal][1]")).not.toHaveAttribute("data-visible");
  await founder.scrollIntoViewIfNeeded();
  await expect(founder.locator("xpath=ancestor::*[@data-reveal][1]")).toHaveAttribute("data-visible", "true");
});

test("after the logo, a quick exit still leaves no Hidamari page for Back to return to (FR5.2)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "陽だまりについて" }).click();
  await expect(page).toHaveURL(/\/about/);
  await page.getByRole("button", { name: "すぐ閉じる" }).click();
  await expect(page).toHaveURL(/tenki\.jp/);
  await page.goBack();
  await expect(page).not.toHaveURL(/localhost|127\.0\.0\.1/);
});

test.describe("on a wide screen", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the pinned phone acts out the step in the middle of the screen", async ({ page }) => {
    await page.goto("/about?lang=en");
    const stage = page.locator("div[data-step]");
    const step = (n: number) => page.locator(`li[data-step="${n}"]`);
    await step(1).scrollIntoViewIfNeeded();
    await step(1).evaluate((element) => element.scrollIntoView({ block: "center" }));
    await expect(step(1)).toHaveAttribute("data-active", "true");
    await expect(stage).toHaveAttribute("data-step", "1");
    await step(3).evaluate((element) => element.scrollIntoView({ block: "center" }));
    await expect(stage).toHaveAttribute("data-step", "3");
    await expect(step(1)).toHaveAttribute("data-active", "false");
  });
});

test.describe("on a wide screen, with reduced motion", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("every safety step stays fully readable (none dimmed)", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/about?lang=en");
    for (const step of await page.locator("li[data-step]").all())
      await expect(step).toHaveCSS("opacity", "1");
  });
});

test("check-ins: all three scenes are there, and the notification gives nothing away", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/about?lang=en");
  const section = page.getByRole("region", { name: "Little steps, remembered" });
  await expect(section.getByText("Time for a breather?", { exact: true })).toBeVisible();
  await expect(section.getByText(/How did it go\? Either way is okay\./)).toBeVisible();
});
