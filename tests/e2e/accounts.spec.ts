import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { emptyAccounts, endSessions } from "./accounts-database";
import { banner, card, replyFinished, say, screen, stubNeutralSite } from "./helpers";

// Accounts on screen (07 slice 2b; FR11, 04 §6 and §9): the sign-in entry, the consent screen and the
// account sheet, against a real Postgres with the test sign-in. Both phones share the one test identity,
// so the tests run one at a time and each starts with no accounts at all.

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await emptyAccounts();
  await stubNeutralSite(page);
  await page.goto("/");
});

const header = (page: Page) => page.getByRole("banner");
const sheet = (page: Page, name: string) => page.getByRole("dialog", { name });
const CONSENTS = [
  "18歳以上です",
  "利用規約に同意します",
  "プライバシーポリシーに同意します",
  /配慮が必要な情報/,
  /米国のAnthropicにデータを送ること/,
];

/** From the chat's header to the consent screen (a first sign-in), or straight back (a known one). */
async function signInFromHeader(page: Page): Promise<void> {
  await header(page).getByRole("button", { name: "サインイン" }).click();
  await sheet(page, "サインイン").getByRole("button", { name: "テスト用サインインで続ける" }).click();
}

/** Ticks every box once the screen has rendered (it renders in the browser, after hydration). */
async function tickEverything(page: Page): Promise<void> {
  await expect(page.getByRole("checkbox")).toHaveCount(CONSENTS.length);
  for (const name of CONSENTS) await page.getByRole("checkbox", { name }).check();
}

async function consentAndStart(page: Page, nickname = ""): Promise<void> {
  await expect(page).toHaveURL(/\/sign-up$/);
  await tickEverything(page);
  if (nickname) await page.getByRole("textbox", { name: /ニックネーム/ }).fill(nickname);
  await page.getByRole("button", { name: "同意してはじめる" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function expectNoSeriousViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

test("an adult is offered sign-in, in the header and on the welcome screen (FR11.1)", async ({ page }) => {
  await expect(header(page).getByRole("button", { name: "サインイン" })).toBeVisible();
  await expect(screen(page).getByText("サインインすると、次に来たときに続きから話せます。")).toBeVisible();
});

test("a first sign-in goes through the consent screen, with nothing pre-ticked (FR11.4)", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signInFromHeader(page);
  await expect(page).toHaveURL(/\/sign-up$/);
  await expect(page.getByRole("checkbox")).toHaveCount(CONSENTS.length);
  await expect(page.getByText("米国にデータを送ること")).toBeVisible();
  await expect(page.getByRole("link", { name: /個人情報保護委員会/ })).toHaveAttribute("href", /ppc\.go\.jp/);
  for (const box of await page.getByRole("checkbox").all()) await expect(box).not.toBeChecked();
  await expectNoSeriousViolations(page);
  const start = page.getByRole("button", { name: "同意してはじめる" });
  await expect(start).toBeDisabled();
  await page.getByRole("checkbox", { name: "18歳以上です" }).check();
  await expect(start).toBeDisabled(); // every consent is required, not only 18+

  await consentAndStart(page, "みどり");
  await expect(header(page).getByRole("button", { name: "アカウント" })).toBeVisible();
  await expect(header(page).getByRole("button", { name: "サインイン" })).toHaveCount(0);
  await header(page).getByRole("button", { name: "アカウント" }).click();
  const account = sheet(page, "アカウント");
  await expect(account.getByRole("textbox", { name: /ニックネーム/ })).toHaveValue("みどり");
  await expect(account.getByText("サインインの方法：テスト用サインイン")).toBeVisible();
  await expect(account.getByText(/年.*月.*日まで残ります/)).toBeVisible();
  await expectNoSeriousViolations(page);
});

test("the conversation carries on through sign-up (04 §6)", async ({ page }) => {
  await say(page, "最近ちょっと疲れてて");
  await replyFinished(page);
  await signInFromHeader(page);
  await consentAndStart(page);
  await expect(page.getByText("最近ちょっと疲れてて")).toBeVisible();
});

test("after signing in, Back from the quick exit doesn't return to Hidamari (FR5.2)", async ({ page }) => {
  await signInFromHeader(page);
  await consentAndStart(page);
  await header(page).getByRole("button", { name: "すぐ閉じる" }).click();
  await expect(page).toHaveURL(/tenki\.jp/);
  await page.goBack();
  expect(page.url()).not.toContain("localhost");
});

test("renames, signs out, and signs back in without consenting again", async ({ page }) => {
  await signInFromHeader(page);
  await consentAndStart(page);
  await header(page).getByRole("button", { name: "アカウント" }).click();
  const account = sheet(page, "アカウント");
  await account.getByRole("textbox", { name: /ニックネーム/ }).fill("そら");
  await account.getByRole("button", { name: "保存する" }).click();
  await expect(account.getByText("保存しました")).toBeVisible();

  await account.getByRole("button", { name: "サインアウト", exact: true }).click();
  await expect(header(page).getByRole("button", { name: "サインイン" })).toBeVisible();

  await signInFromHeader(page);
  await expect(page).toHaveURL(/\/$/); // a known identity skips the consent screen
  await header(page).getByRole("button", { name: "アカウント" }).click();
  await expect(sheet(page, "アカウント").getByRole("textbox", { name: /ニックネーム/ })).toHaveValue("そら");
});

test("an ended session says so, and 'sign in again' opens the sign-in sheet and keeps it open", async ({
  page,
}) => {
  await signInFromHeader(page);
  await consentAndStart(page);
  await header(page).getByRole("button", { name: "アカウント" }).click();
  await endSessions();
  const account = sheet(page, "アカウント");
  await account.getByRole("textbox", { name: /ニックネーム/ }).fill("そら");
  await account.getByRole("button", { name: "保存する" }).click();
  await expect(account.getByText("サインインが切れています")).toBeVisible();

  await account.getByRole("button", { name: "もう一度サインインする" }).click();
  const signIn = sheet(page, "サインイン");
  await expect(signIn).toBeVisible();
  await page.waitForTimeout(500); // the switched-away sheet's late close event must not shut this one
  await expect(signIn).toBeVisible();
  await expect(account).toBeHidden();
});

test("delete everything asks twice, then clears the account and this conversation (FR11.6, 04 §9)", async ({
  page,
}) => {
  await signInFromHeader(page);
  await consentAndStart(page);
  await say(page, "最近ちょっと疲れてて");
  await replyFinished(page);

  await header(page).getByRole("button", { name: "アカウント" }).click();
  const account = sheet(page, "アカウント");
  await account.getByRole("button", { name: "すべて削除する" }).click();
  await account.getByRole("button", { name: "やめる" }).click(); // the first tap alone deletes nothing
  await account.getByRole("button", { name: "すべて削除する" }).click();
  await account.getByRole("button", { name: "削除する", exact: true }).click();

  await expect(sheet(page, "すべて削除").getByText("すべて削除しました")).toBeVisible();
  await sheet(page, "すべて削除").getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByText("最近ちょっと疲れてて")).toHaveCount(0);
  await expect(header(page).getByRole("button", { name: "サインイン" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "ここに書いてね" })).toBeFocused();

  await signInFromHeader(page);
  await expect(page).toHaveURL(/\/sign-up$/); // the account is gone: a new sign-in consents again
});

test("delete everything keeps the support contacts when the card was showing (FR5, 04 §9)", async ({
  page,
}) => {
  await signInFromHeader(page);
  await consentAndStart(page);
  await say(page, "もう死にたい");
  await expect(card(page)).toBeVisible();
  await replyFinished(page);

  await header(page).getByRole("button", { name: "アカウント" }).click();
  const account = sheet(page, "アカウント");
  await account.getByRole("button", { name: "すべて削除する" }).click();
  await account.getByRole("button", { name: "削除する", exact: true }).click();
  await sheet(page, "すべて削除").getByRole("button", { name: "閉じる" }).click();

  await expect(page.getByText("もう死にたい")).toHaveCount(0);
  await expect(screen(page).getByRole("heading", { name: "サポートはここにあります" })).toBeVisible();
});

test("a consent screen whose sign-up has run out says so, and offers sign-in again", async ({ page }) => {
  await page.goto("/sign-up"); // no pending sign-up cookie
  await tickEverything(page);
  await page.getByRole("button", { name: "同意してはじめる" }).click();
  await expect(banner(page)).toContainText("もう一度サインインしてください");

  await page.getByRole("button", { name: "テスト用サインインで続ける" }).click();
  await consentAndStart(page); // a fresh pending sign-up: this time it works
  await expect(header(page).getByRole("button", { name: "アカウント" })).toBeVisible();
});

test("sign-in is never offered in teen mode (FR11.1, FR13)", async ({ page }) => {
  await expect(header(page).getByRole("button", { name: "サインイン" })).toBeVisible();
  await say(page, "中2なんだけど、部活でくやしいことがあって");
  await replyFinished(page);
  await expect(header(page).getByRole("button", { name: "サインイン" })).toHaveCount(0);
});
