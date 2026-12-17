import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { composer, say, screen, stubNeutralSite } from "./helpers";

// Accessibility (NFR-U2, 06 §12): axe on the screen and every sheet, and the whole path by keyboard.

async function expectNoSeriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await stubNeutralSite(page);
  // Sheets slide in; with motion reduced (which the app honours) axe measures them as they finally
  // look, not half-transparent mid-animation.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
});

test("the welcome screen", async ({ page }) => {
  await expectNoSeriousViolations(page);
});

test("a conversation with the support card", async ({ page }) => {
  await say(page, "もう死にたい");
  await expectNoSeriousViolations(page);
});

test("the support sheet", async ({ page }) => {
  await page.getByRole("button", { name: "話せる場所" }).first().click();
  await expect(page.getByRole("dialog", { name: "話せる場所" })).toBeVisible();
  await expectNoSeriousViolations(page);
});

test("the privacy sheet", async ({ page }) => {
  await page
    .getByRole("button", { name: /くわしく|プライバシー/ })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoSeriousViolations(page);
});

test("the きもちメモ sheet", async ({ page }) => {
  await say(page, "中2なんだけど、部活でくやしいことがあって");
  await page.getByRole("button", { name: "今日はここまで" }).click();
  await expect(page.getByRole("dialog", { name: "きもちメモ" })).toContainText("部活");
  await expectNoSeriousViolations(page);
});

test("the whole path works by keyboard: write, send, open the contacts, close them (NFR-U2)", async ({
  page,
}) => {
  await composer(page).focus();
  await page.keyboard.type("こんにちは");
  await page.keyboard.press("Enter");
  await expect(screen(page).getByText(/こんにちは/)).toBeVisible();
  const supportButton = page.getByRole("button", { name: "話せる場所" }).first();
  await supportButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "話せる場所" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "話せる場所" })).toBeHidden();
  await expect(supportButton).toBeFocused();
});
