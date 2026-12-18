import { expect, test, type Page } from "@playwright/test";
import { card, composer, screen, stubNeutralSite } from "./helpers";

// When the day's budget is spent (HIDAMARI_BUDGET_PREVIEW=all on this server): someone in crisis is
// told calmly, inside the conversation, right above the people they can reach (FR5, 03 §11).

test.beforeEach(async ({ page }) => {
  await stubNeutralSite(page);
  await page.goto("/");
});

async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await composer(page).press("Enter");
}

test("in a crisis, the note is in the conversation, above the support card, not an error banner", async ({
  page,
}) => {
  await send(page, "もう死にたい");
  const note = screen(page).getByRole("alert").filter({ hasText: "あなたのせいではありません" });
  await expect(note).toBeVisible();
  // Scrolled to the note itself, not past it to the bottom of the card.
  await expect(note).toBeInViewport({ ratio: 1 });
  await expect(card(page)).toBeVisible();
  const noteBox = await note.boundingBox();
  const cardBox = await card(page).boundingBox();
  expect(noteBox && cardBox && noteBox.y < cardBox.y).toBe(true);
  // One alert in the page itself (Next's route announcer is outside it).
  await expect(screen(page).getByRole("alert")).toHaveCount(1);
  // A first message: the note stands on its own, not under the welcome's starters.
  await expect(page.getByRole("list", { name: "話しはじめのきっかけ" })).toHaveCount(0);
});

test("otherwise, resting stays in the banner, with the contacts a tap away", async ({ page }) => {
  await send(page, "こんにちは");
  await expect(screen(page).getByRole("alert")).toContainText("朝9時");
  await expect(page.getByRole("button", { name: "話せる場所" }).last()).toBeVisible();
});
