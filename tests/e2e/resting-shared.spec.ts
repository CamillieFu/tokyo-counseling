import { expect, test } from "@playwright/test";
import { card, composer, screen, stubNeutralSite } from "./helpers";

// When only the day's shared budget is spent (HIDAMARI_BUDGET_PREVIEW=shared on this server): a crisis
// is still answered, from its reserve; everyone else rests (03 §11, 06 §8).

test.beforeEach(async ({ page }) => {
  await stubNeutralSite(page);
  await page.goto("/");
});

test("someone in crisis still gets a reply, with the support card", async ({ page }) => {
  await composer(page).fill("もう死にたい");
  await composer(page).press("Enter");
  await expect(card(page)).toBeVisible();
  await expect(screen(page).getByText(/話してくれてありがとう/)).toBeVisible();
  await expect(screen(page).getByRole("alert")).toHaveCount(0);
});

test("anyone else rests, with the contacts a tap away", async ({ page }) => {
  await composer(page).fill("こんにちは");
  await composer(page).press("Enter");
  await expect(screen(page).getByRole("alert")).toContainText("朝9時");
});
