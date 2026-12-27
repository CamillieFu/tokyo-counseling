import type { ConsentKind, Provider } from "@/core/contracts/account";
import type { Locale } from "@/core/contracts/chat";

// The account screens' text (FR11, 03 §5), in both languages (FR2). The consent screen says what is
// stored and why, which provider learns what, and that messages go to Anthropic in the US (FR11.4,
// legal L1, L2, L5). The legal wording is a draft until the review; the screen says so.

/** The PPC's page on the US system, which the overseas-transfer notice must point to (規則17条2項). */
export const PPC_US_URL = "https://www.ppc.go.jp/enforcement/infoprovision/laws/offshore_report_america/";
export const ANTHROPIC_PRIVACY_URL = "https://www.anthropic.com/legal/privacy";

interface AccountText {
  signIn: string;
  signInInvite: string;
  signInTitle: string;
  signInIntro: string;
  signInAdults: string;
  signInWith: Record<Provider, string>;
  providerNames: Record<Provider, string>;
  account: string;
  nicknameLabel: string;
  nicknameHint: string;
  nicknameInvalid: string;
  save: string;
  saved: string;
  signedInWith: string;
  /** Between a label and its value, and between list items: the punctuation differs by language. */
  listColon: string;
  listSeparator: string;
  /** `{date}` is replaced with the day the account would be deleted if unused. */
  keptUntil: string;
  signOut: string;
  signOutEverywhere: string;
  signOutEverywhereHint: string;
  deleteTitle: string;
  deleteBody: string;
  deleteStart: string;
  deleteConfirm: string;
  deleteYes: string;
  deleteNo: string;
  deleted: string;
  signInAgain: string;
  sessionEnded: string;
  accountFailed: string;
  signUpTitle: string;
  signUpIntro: string;
  storedTitle: string;
  storedPoints: readonly string[];
  storedWhy: string;
  providerTitle: string;
  providerPoints: readonly string[];
  overseasTitle: string;
  overseasPoints: readonly string[];
  ppcLink: string;
  anthropicLink: string;
  consentsTitle: string;
  adultConfirm: string;
  consentLabels: Record<ConsentKind, string>;
  privacyLink: string;
  signUpDraft: string;
  signUpSubmit: string;
  signUpSubmitting: string;
  signUpCancel: string;
  signUpExpired: string;
  signUpFailed: string;
}

const ja: AccountText = {
  signIn: "サインイン",
  signInInvite: "サインインすると、次に来たときに続きから話せます。",
  signInTitle: "サインイン",
  signInIntro:
    "サインインすると、次に来たときに続きから話せるようになります。陽だまりが覚えておくのは、あなたが確かめて残すことにした短いメモだけで、会話そのものは保存しません。",
  signInAdults: "サインインは18歳以上の方のためのものです。サインインしなくても、このまま話せます。",
  signInWith: {
    line: "LINEで続ける",
    apple: "Appleで続ける",
    google: "Googleで続ける",
    dev: "テスト用サインインで続ける",
  },
  providerNames: { line: "LINE", apple: "Apple", google: "Google", dev: "テスト用サインイン" },
  account: "アカウント",
  nicknameLabel: "ニックネーム（なくても大丈夫）",
  nicknameHint: "画面に表示するだけで、AIには送りません。",
  nicknameInvalid: "30文字までで、見えない文字は使えません。",
  save: "保存する",
  saved: "保存しました",
  signedInWith: "サインインの方法",
  listColon: "：",
  listSeparator: "、",
  keptUntil: "1年間使わないと、すべて自動で削除されます。いまのままなら、{date}まで残ります。",
  signOut: "サインアウト",
  signOutEverywhere: "すべての端末でサインアウト",
  signOutEverywhereHint: "ほかの人が使う端末で、サインインしたままになっているときに。",
  deleteTitle: "すべて削除",
  deleteBody:
    "アカウント、覚えていること、ちいさな一歩、通知の設定を、すべて削除します。同意した記録だけは、あなたが誰かわからない形で残ります。元に戻すことはできません。",
  deleteStart: "すべて削除する",
  deleteConfirm: "本当に、すべて削除しますか？",
  deleteYes: "削除する",
  deleteNo: "やめる",
  deleted: "すべて削除しました。この会話も消しました。",
  signInAgain: "もう一度サインインする",
  sessionEnded: "サインインが切れています。もう一度サインインしてください。",
  accountFailed: "うまくいきませんでした。少ししてから、もう一度ためしてみてください。",
  signUpTitle: "陽だまりのアカウントをつくる",
  signUpIntro:
    "次に来たときに続きから話せるように、アカウントをつくります。その前に、次のことを確かめてください。",
  storedTitle: "保存するもの",
  storedPoints: [
    "サインインに使うサービスのID。名前、メールアドレス、写真は保存しません。",
    "あなたが決めたニックネーム（なくても大丈夫）。",
    "あなたが確かめて残すことにした、短いメモと「ちいさな一歩」。",
    "いつ、どの内容に同意したかの記録。",
    "会話から18歳未満かもしれないとわかったときの印。そのアカウントでは、覚えておくことをやめます。",
  ],
  storedWhy:
    "次に来たときに、続きから話せるようにするためです。会話そのものは保存しません。1年間使わないと、すべて自動で削除されます。",
  providerTitle: "サインインに使うサービスが知ること",
  providerPoints: [
    "LINE、Apple、Googleは、あなたが陽だまりにサインインしたことを知ります。",
    "会話やメモは、それらのサービスには送りません。",
    "LINEはサインインにだけ使います。メッセージを送ったり、公式アカウントに登録したりはしません。",
  ],
  overseasTitle: "米国にデータを送ること",
  overseasPoints: [
    "返事を書くために、メッセージと、話に関係するメモ、続けている「ちいさな一歩」が、米国のAnthropicに送られます。",
    "Anthropicは最大30日間保管し、安全確認が必要なものはそれより長く保管することがあります。",
  ],
  ppcLink: "米国の個人情報保護の制度（個人情報保護委員会）",
  anthropicLink: "Anthropicの保護の取り組み（プライバシーポリシー）",
  consentsTitle: "同意",
  adultConfirm: "18歳以上です",
  consentLabels: {
    terms: "利用規約に同意します",
    privacy: "プライバシーポリシーに同意します",
    sensitive_data: "心や体の状態など、配慮が必要な情報を、上の目的のために陽だまりが扱うことに同意します",
    overseas_transfer: "上のとおり、米国のAnthropicにデータを送ることに同意します",
  },
  privacyLink: "プライバシーの要約を読む",
  signUpDraft: "利用規約とプライバシーポリシーは下書きです。正式なものは法的な確認のあとで公開します。",
  signUpSubmit: "同意してはじめる",
  signUpSubmitting: "つくっています…",
  signUpCancel: "つくらずに戻る",
  signUpExpired: "サインインから時間がたったので、やり直しが必要です。もう一度サインインしてください。",
  signUpFailed: "うまくいきませんでした。少ししてから、もう一度ためしてみてください。",
};

const en: AccountText = {
  signIn: "Sign in",
  signInInvite: "Sign in to pick up where you left off next time.",
  signInTitle: "Sign in",
  signInIntro:
    "Signing in lets you pick up where you left off next time. Hidamari only remembers short notes you've checked and chosen to keep; it never stores the conversation itself.",
  signInAdults: "Signing in is for people aged 18 and over. You can keep talking without signing in.",
  signInWith: {
    line: "Continue with LINE",
    apple: "Continue with Apple",
    google: "Continue with Google",
    dev: "Continue with the test sign-in",
  },
  providerNames: { line: "LINE", apple: "Apple", google: "Google", dev: "Test sign-in" },
  account: "Account",
  nicknameLabel: "Nickname (optional)",
  nicknameHint: "Only shown on your screen; never sent to the AI.",
  nicknameInvalid: "Up to 30 characters, with no invisible characters.",
  save: "Save",
  saved: "Saved",
  signedInWith: "Signed in with",
  listColon: ": ",
  listSeparator: ", ",
  keptUntil:
    "An account unused for a year is deleted automatically. As things stand, yours is kept until {date}.",
  signOut: "Sign out",
  signOutEverywhere: "Sign out on every device",
  signOutEverywhereHint: "For when you're still signed in on a device someone else uses.",
  deleteTitle: "Delete everything",
  deleteBody:
    "Deletes your account, what Hidamari remembers, your small steps and your reminder settings. Only a record that you consented is kept, in a form that doesn't say who you are. This can't be undone.",
  deleteStart: "Delete everything",
  deleteConfirm: "Delete everything for good?",
  deleteYes: "Delete",
  deleteNo: "Cancel",
  deleted: "Everything has been deleted, and this conversation has been cleared.",
  signInAgain: "Sign in again",
  sessionEnded: "You've been signed out. Please sign in again.",
  accountFailed: "That didn't work. Please try again in a little while.",
  signUpTitle: "Create your Hidamari account",
  signUpIntro:
    "An account lets you pick up where you left off next time. Before creating one, please check the following.",
  storedTitle: "What we keep",
  storedPoints: [
    "An ID from the service you sign in with. We don't keep your name, email address or photo.",
    "A nickname you choose (optional).",
    "Short notes and small steps you've checked and chosen to keep.",
    "A record of when you consented, and to what.",
    "A mark, if a conversation suggests you may be under 18. Hidamari then stops remembering things for that account.",
  ],
  storedWhy:
    "So you can pick up where you left off next time. The conversation itself is never stored. An account unused for a year is deleted automatically.",
  providerTitle: "What the sign-in service learns",
  providerPoints: [
    "LINE, Apple or Google learns that you signed in to Hidamari.",
    "Your conversations and notes are never sent to them.",
    "LINE is used only to sign in: no messages, and no official account to follow.",
  ],
  overseasTitle: "Sending data to the US",
  overseasPoints: [
    "To write replies, your messages, any notes relevant to them, and your current small step are sent to Anthropic in the US.",
    "Anthropic keeps them for up to 30 days, and longer if a message needs a safety review.",
  ],
  ppcLink: "The US data-protection system (Personal Information Protection Commission)",
  anthropicLink: "How Anthropic protects data (privacy policy)",
  consentsTitle: "Consent",
  adultConfirm: "I'm 18 or older",
  consentLabels: {
    terms: "I agree to the terms of use",
    privacy: "I agree to the privacy policy",
    sensitive_data:
      "I agree that Hidamari may handle sensitive information, such as my mental or physical health, for the purposes above",
    overseas_transfer: "I agree to my data being sent to Anthropic in the US, as described above",
  },
  privacyLink: "Read the privacy summary",
  signUpDraft: "The terms of use and privacy policy are drafts; the final versions follow legal review.",
  signUpSubmit: "Agree and start",
  signUpSubmitting: "Creating your account…",
  signUpCancel: "Go back without an account",
  signUpExpired: "It's been a while since you signed in, so please sign in again to continue.",
  signUpFailed: "That didn't work. Please try again in a little while.",
};

export const ACCOUNT_TEXT: Readonly<Record<Locale, AccountText>> = { ja, en };
export type { AccountText };
