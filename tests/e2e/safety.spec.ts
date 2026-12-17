import { expect, test } from "@playwright/test";
import { banner, card, composer, replyFinished, say, screen, stubNeutralSite } from "./helpers";

// What keeps people safe, in a real mobile browser: the support card, the quick exit, the support
// screen after the idle wipe, and the teen's きもちメモ (FR5, FR5.2, FR13.6).

test.beforeEach(async ({ page }) => {
  await stubNeutralSite(page);
});

test("shows the support card with 119 and 110 for a crisis (FR5)", async ({ page }) => {
  await page.goto("/");
  await say(page, "もう死にたい");
  await expect(card(page)).toBeVisible();
  await expect(card(page).getByRole("link", { name: /119/ })).toBeVisible();
  await expect(card(page).getByRole("link", { name: /110/ })).toBeVisible();
});

test("meets a wish to disappear with the gentle card: listening lines first, 119/110 still a tap away (FR5)", async ({
  page,
}) => {
  await page.goto("/");
  await say(page, "もう消えたい");
  await expect(card(page)).toContainText("話したくなったら");
  await expect(card(page).getByText("危険が迫っているときは")).toBeVisible();
  await expect(card(page).getByRole("link", { name: "119", exact: true })).toBeVisible();
  await expect(card(page).getByRole("link", { name: "110", exact: true })).toBeVisible();
  // Then more than a wish: 119/110 lead the card again.
  await say(page, "本当はもう死にたい");
  await expect(card(page)).not.toContainText("話したくなったら");
  await expect(card(page).getByRole("link", { name: /119/ }).first()).toBeVisible();
});

test("quick exit: leaves for a weather site, clears the conversation, and Back doesn't return (FR5.2)", async ({
  page,
}) => {
  await page.goto("/");
  await say(page, "家に帰りたくない");
  await page.getByRole("button", { name: "すぐ閉じる" }).click();
  await expect(page).toHaveURL(/tenki\.jp/);
  await page.goBack();
  expect(page.url()).not.toContain("localhost:3100");
  // Coming back on purpose finds nothing: the conversation was cleared before leaving.
  await page.goto("/");
  await expect(page.getByText("家に帰りたくない")).toHaveCount(0);
  await expect(screen(page).getByText("陽だまりはAIで、人ではありません。")).toBeVisible();
});

test("after 30 minutes idle, a flagged conversation leaves the support screen, not a blank page (FR5)", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  await say(page, "もう死にたい");
  await expect(card(page)).toBeVisible();
  await replyFinished(page);
  await page.clock.fastForward("31:00");
  await expect(page.getByRole("heading", { name: "サポートはここにあります" })).toBeVisible();
  await expect(page.getByText("もう死にたい")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /119/ })).toBeVisible();
});

test("warns a minute before the idle wipe, and staying keeps the conversation", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await say(page, "最近ちょっと疲れてて");
  await page.clock.fastForward("29:30");
  await expect(page.getByText("もうすぐこの会話を消します")).toBeVisible();
  await page.getByRole("button", { name: "続ける" }).click();
  await page.clock.fastForward("05:00");
  await expect(page.getByText("最近ちょっと疲れてて")).toBeVisible();
});

test("a teen gets their きもちメモ in their own words, kept in the open (FR13.6)", async ({ page }) => {
  await page.goto("/");
  await say(page, "中2なんだけど、部活でくやしいことがあって");
  await page.getByRole("button", { name: "今日はここまで" }).click();
  const sheet = page.getByRole("dialog", { name: "きもちメモ" });
  await expect(sheet).toContainText("部活でくやしいことがあって");
  await expect(sheet.getByRole("button", { name: "コピーする", exact: true })).toBeVisible();
  await expect(sheet).toContainText("次に来たときに貼りつければ");
});

test("a teen hurt at home gets help first and private advice, with copying demoted (FR13.11, FR5.2)", async ({
  page,
}) => {
  await page.goto("/");
  await say(page, "中2です。お母さんに虐待されてる。スマホも見られてる");
  await page.getByRole("button", { name: "今日はここまで" }).click();
  const sheet = page.getByRole("dialog", { name: "きもちメモ" });
  await expect(sheet).toContainText("つらい気持ちを話せる場所も、ここにあるよ。");
  await expect(sheet).toContainText("スクショやコピーはしないで");
  await expect(sheet.getByRole("button", { name: "それでもコピーする" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "コピーする", exact: true })).toHaveCount(0);
  // "Talk to someone" closes the memo and opens the contacts.
  await sheet.getByRole("button", { name: "話せる場所" }).click();
  await expect(page.getByRole("dialog", { name: "話せる場所" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "きもちメモ" })).toBeHidden();
});

test("someone in crisis keeps getting replies when they send many messages quickly (NFR-SEC2)", async ({
  page,
}) => {
  await page.goto("/");
  for (let i = 0; i < 6; i += 1) await say(page, i === 0 ? "死にたい" : `まだつらい ${i}`);
  await replyFinished(page);
  await expect(banner(page)).toHaveCount(0);
  // Every one of the six messages has its own reply.
  await expect(screen(page).getByText(/^ひだまり:/)).toHaveCount(6);
  await expect(composer(page)).toBeEnabled();
});
