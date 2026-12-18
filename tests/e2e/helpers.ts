import { expect, type Page } from "@playwright/test";

/**
 * How long a reply may take to finish: generous, because CI's Linux WebKit is slow under load and a
 * crisis turn also waits for the safety check; a reply that never finishes still fails.
 */
const REPLY_DONE_MS = 20_000;

/** The quick exit's neutral site, answered locally so tests never depend on the internet. */
export async function stubNeutralSite(page: Page): Promise<void> {
  await page.route("https://tenki.jp/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>天気</title><p>weather</p>" }),
  );
}

export const composer = (page: Page) => page.getByRole("textbox", { name: "ここに書いてね" });

/**
 * Sends a message the way a person does (typing, then Enter). The send button only comes back once the
 * previous reply has finished, so waiting for it is waiting for that reply.
 */
export async function say(page: Page, text: string): Promise<void> {
  await composer(page).fill(text);
  await expect(page.getByRole("button", { name: "送る" })).toBeEnabled({ timeout: REPLY_DONE_MS });
  await composer(page).press("Enter");
  await expect(composer(page)).toHaveValue("");
}

/** Waits until the reply to the last message has finished streaming. */
export async function replyFinished(page: Page): Promise<void> {
  await composer(page).fill("…");
  await expect(page.getByRole("button", { name: "送る" })).toBeEnabled({ timeout: REPLY_DONE_MS });
  await composer(page).fill("");
}

/** The screen's own content, without the closed sheets that stay in the page. */
export const screen = (page: Page) => page.getByRole("main");

/** The error banner (Next's route announcer is an empty alert too). */
export const banner = (page: Page) => page.getByRole("alert").filter({ hasText: /./ });

/** The support card in the conversation (a region named like the header button). */
export const card = (page: Page) => page.getByRole("region", { name: "話せる場所" });
