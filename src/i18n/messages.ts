import type { ErrorCode, Locale } from "@/core/contracts/chat";

// Every piece of UI text, in both languages (FR2). Calm and plain (P1, FR9): no clinical words, no
// alarm, and errors that never blame the person. English has the same keys, checked by the type.

const ja = {
  appName: "陽だまり",
  aboutLabel: "陽だまりについて",
  talkToSomeone: "話せる場所",
  quickExit: "すぐ閉じる",
  quickExitHelp:
    "すぐに別のページに切り替えて、この会話を消します。ブラウザの履歴などに残るものを完全には消せないこともあります。",
  switchLanguage: "English",
  noticeShort:
    "陽だまりはAIで、人ではありません。返事を書くために、メッセージは米国のAnthropicに送られます。陽だまりには保存されません。",
  noticeLink: "くわしく",
  quickExitHint: "右上の × かEscキーで、すぐに別のページに切り替わり、この会話は消えます。",
  privacyTitle: "陽だまりと、あなたの言葉",
  privacyPoints: [
    "陽だまりはAIで、人ではありません。",
    "返事を書くために、メッセージは米国のAnthropicに送られます。Anthropicは最大30日間保管し、安全確認が必要なものはそれより長く保管することがあります。",
    "陽だまりは会話を保存しません。会話はこのタブの中だけにあり、30分操作がないと消えます。",
    "陽だまりは誰にも連絡できません。警察や家族などに知らせることもありません。",
    "右上の × は痕跡を減らしますが、ブラウザの履歴などをすべて消すことはできません。",
  ],
  privacyDraft: "これは要約の下書きです。正式なプライバシーポリシーは法的な確認のあとで公開します。",
  privacyBack: "陽だまりへ戻る",
  supportAppeared: "話せる場所を、下に表示しました。",
  welcome: "こんにちは。ここは、思っていることをそのまま置いていける場所です。",
  starters: ["最近よく眠れない", "仕事のことで疲れた", "誰かと話したい", "なんとなくモヤモヤ"],
  startersLabel: "話しはじめのきっかけ",
  assistantName: "ひだまり",
  youName: "あなた",
  placeholder: "ここに書いてね",
  send: "送る",
  thinking: "考えています…",
  cutOff: "（返事が途中で切れてしまいました）",
  startOver: "はじめから",
  startOverConfirm: "いまの会話を消して、はじめからにしますか？",
  startOverYes: "消してはじめる",
  startOverNo: "このまま続ける",
  retry: "もう一度送る",
  close: "閉じる",
  supportTitle: "話せる場所",
  supportIntro: "いま、話を聞いてくれる人たちがいる場所です。",
  supportCardLead: "ひとりで抱えなくて大丈夫。話せる場所をここに置いておくね。",
  supportCardLeadOther:
    "あなたのことでも、まわりの大切な人のことでも、ここで相談できるよ。誰かを支えるのは重いことだから、ひとりで抱えなくていいからね。",
  seeAll: "すべて見る",
  supportCardLeadGentle: "話したくなったら、話を聞いてくれる人たちがここにいるよ。",
  emergencyLine: "いま危ないと感じたら",
  call: "電話する",
  open: "開く",
  japaneseOnly: "日本語のみ",
  idleWarning: "しばらく操作がないので、もうすぐこの会話を消します。",
  idleContinue: "続ける",
  supportStillHere: "サポートはここにあります",
  restingPageTitle: "陽だまりは、いまお休みしています",
  restingPageBody:
    "いまは陽だまりとお話しできません。話を聞いてくれる人たちには、いつでも連絡できます。いま危ないと感じたら、119か110に電話してください。",
  supportStillHereBody: "会話は消えましたが、話せる場所はここにあります。",
  newConversation: "新しく話しはじめる",
  offline: "いまうまくつながりません。少ししてから、もう一度送ってみてください。",
  errors: {
    invalid_request: "うまく送れませんでした。もう一度試してみてください。",
    signed_out: "うまく送れませんでした。もう一度試してみてください。",
    recent_sign_in_required: "大切な操作なので、もう一度サインインしてください。",
    forbidden_origin: "うまく送れませんでした。ページを開き直して、もう一度試してみてください。",
    teen_mode: "うまく送れませんでした。もう一度試してみてください。",
    not_found: "うまく送れませんでした。もう一度試してみてください。",
    step_already_open: "うまく送れませんでした。もう一度試してみてください。",
    too_long: "少し長いみたい。分けて送ってみてください。",
    unsafe_note: "うまく送れませんでした。もう一度試してみてください。",
    rate_limited: "少し間をおいてから、また話しかけてね。",
    resting:
      "今日はたくさんの人が話していて、陽だまりはいまお返事ができません。日本時間の朝9時に、また話せるようになります。「話せる場所」の窓口には、いまも連絡できます。",
    resting_crisis:
      "いまは陽だまりから返事ができなくなっています。あなたのせいではありません。あなたの話を聞いてくれる人が、ほかにもいます。よければ、「話せる場所」の窓口に連絡してみてください。いま、つらくて危ないと感じているなら、ためらわずに連絡してください。",
    paused:
      "陽だまりは、いまお休みしています。話を聞いてくれる人たちには、いつでも連絡できます。いま危ないと感じたら、119か110に電話してください。",
    upstream_unavailable: "いまうまくつながりません。少ししてから、もう一度送ってみてください。",
    internal: "いまうまくつながりません。少ししてから、もう一度送ってみてください。",
  } satisfies Record<ErrorCode, string>,
  wrapUp: "今日はここまで",
  wrapUpTitle: "きもちメモ",
  wrapUpLoading: "メモをまとめているよ…",
  wrapUpIntro: "今日話したことを、あなたの言葉でまとめたよ。",
  wrapUpKeep:
    "コピーかスクショで残せるよ。このまま大人に見せてもいいし、次に来たときに貼りつければ、続きから話せるよ。陽だまりにはメモを残さないよ。",
  /** When an adult at home may be the problem (FR5.2): nothing left where they could find it. */
  wrapUpKeepPrivate:
    "陽だまりにはメモを残さないよ。おうちの人に見つけられたくないときは、スクショやコピーはしないで、いちばん大事な一行だけ覚えておこう。信頼できる大人に見せたいときは、この画面をそのまま見せてね。話せる大人は、学校の先生やチャイルドラインにもいるよ。",
  /** Fixed lines, never written by the model, shown above a flagged teen's memo (FR13.11). */
  wrapUpDanger: "いま危ないと感じたら、110（警察）か119（救急）に電話してね。話せる場所もここにあるよ。",
  wrapUpSupport: "つらい気持ちを話せる場所も、ここにあるよ。",
  wrapUpFriend: "友だちのことを、ひとりでかかえなくていいよ。学校の先生や、チャイルドラインにも話せるよ。",
  /** Under a failed memo, for a teen whose card is showing: help is still one tap away. */
  wrapUpFailedSupport: "いま話したい気持ちがあるなら、「話せる場所」にも連絡できるよ。",
  wrapUpCopyAnyway: "それでもコピーする",
  wrapUpCopyWarning: "コピーは、ほかの人に見られる場所に残ることがあるよ。",
  wrapUpCopy: "コピーする",
  wrapUpCopied: "コピーしたよ",
  wrapUpFailed: "いまはメモを作れなかった。少ししてから、もう一度ためしてみてね。",
  /** Between sentences joined into one message: none in Japanese. */
  sentenceSeparator: "",
  /** Added to `resting_crisis` only when the contacts shown include a chat. */
  restingCrisisChat: "電話が難しければ、チャットの窓口もあります。",
  /** Added while resting when the unsent message went back into the box. */
  draftKept: "書いた言葉は、入力欄に残っています。",
  /** Instead of `upstream_unavailable` when the card is showing: the contacts come first. */
  unavailableWithSupport:
    "いまうまく返事ができません。少ししてから、もう一度送ってみてください。そのあいだも、「話せる場所」の窓口には連絡できます。",
} as const;

type Messages = {
  [K in keyof typeof ja]: (typeof ja)[K] extends readonly string[]
    ? readonly string[]
    : (typeof ja)[K] extends string
      ? string
      : Record<ErrorCode, string>;
};

const en: Messages = {
  appName: "Hidamari",
  aboutLabel: "About Hidamari",
  talkToSomeone: "Talk to someone",
  quickExit: "Leave quickly",
  quickExitHelp:
    "Switches straight to another page and clears this conversation. It can't remove every trace, such as your browser history.",
  switchLanguage: "日本語",
  noticeShort:
    "Hidamari is an AI, not a person. To write replies, your messages are sent to Anthropic in the US. Hidamari doesn't save them.",
  noticeLink: "More",
  quickExitHint:
    "The × at the top right, or the Esc key, switches straight to another page and clears this conversation.",
  privacyTitle: "Hidamari and your words",
  privacyPoints: [
    "Hidamari is an AI, not a person.",
    "To write replies, your messages are sent to Anthropic in the US. Anthropic keeps them for up to 30 days, and longer if a message needs a safety review.",
    "Hidamari doesn't store your conversation. It stays in this browser tab and is cleared after 30 minutes without activity.",
    "Hidamari can't contact anyone, including the police or your family.",
    "The × at the top right reduces traces but can't remove everything, such as your browser history.",
  ],
  privacyDraft: "This is a draft summary; the full privacy policy follows legal review.",
  privacyBack: "Back to Hidamari",
  supportAppeared: "Places you can talk to are shown below.",
  welcome: "Hi. This is a quiet place to put down whatever's on your mind.",
  starters: ["I can't sleep lately", "Work has worn me out", "I want to talk to someone", "I just feel off"],
  startersLabel: "Ways to start",
  assistantName: "Hidamari",
  youName: "You",
  placeholder: "Write here",
  send: "Send",
  thinking: "Thinking…",
  cutOff: "(The reply was cut off.)",
  startOver: "Start over",
  startOverConfirm: "Clear this conversation and start over?",
  startOverYes: "Clear and start over",
  startOverNo: "Keep talking",
  retry: "Send again",
  close: "Close",
  supportTitle: "Talk to someone",
  supportIntro: "Places where people will listen to you right now.",
  supportCardLead: "You don't have to carry this alone. Here are places you can talk to.",
  supportCardLeadOther:
    "Whether it's about you or someone you care about, you can talk to these places. Supporting someone is heavy, and you don't have to carry it alone.",
  seeAll: "See all",
  supportCardLeadGentle: "If you'd like to talk to someone, these people are here to listen.",
  emergencyLine: "If you're not safe right now:",
  call: "Call",
  open: "Open",
  japaneseOnly: "Japanese only",
  idleWarning: "It's been quiet for a while, so this conversation will be cleared soon.",
  idleContinue: "Keep going",
  supportStillHere: "Support is still here",
  restingPageTitle: "Hidamari is resting right now",
  restingPageBody:
    "You can't talk with Hidamari at the moment. The people below are there to listen, any time. If you're not safe right now, call 119 or 110.",
  supportStillHereBody: "The conversation was cleared, but the places you can talk to are still here.",
  newConversation: "Start a new conversation",
  offline: "Can't connect right now. Please try sending again in a little while.",
  errors: {
    invalid_request: "That didn't send. Please try again.",
    signed_out: "That didn't send. Please try again.",
    recent_sign_in_required: "This is an important change, so please sign in again first.",
    forbidden_origin: "That didn't send. Please reload the page and try again.",
    teen_mode: "That didn't send. Please try again.",
    not_found: "That didn't send. Please try again.",
    step_already_open: "That didn't send. Please try again.",
    too_long: "That's a little long. Try sending it in parts.",
    unsafe_note: "That didn't send. Please try again.",
    rate_limited: "Let's take a short pause, then talk again.",
    resting:
      "So many people have talked with Hidamari today that it can't reply right now. You'll be able to chat again at 9:00 a.m. Japan time. The contacts under \"Talk to someone\" are there for you right now.",
    resting_crisis:
      "Hidamari can't reply right now. This isn't your fault, and you're not alone. There are people who will listen, and you can reach them under \"Talk to someone\". If you feel you're in danger right now, please don't hesitate to reach out.",
    paused:
      "Hidamari is resting right now. The people below are there to listen, any time. If you're not safe right now, call 119 or 110.",
    upstream_unavailable: "Can't connect right now. Please try sending again in a little while.",
    internal: "Can't connect right now. Please try sending again in a little while.",
  },
  wrapUp: "That's enough for today",
  wrapUpTitle: "Feelings note",
  wrapUpLoading: "Putting your note together…",
  wrapUpIntro: "Here's what you talked about today, in your own words.",
  wrapUpKeep:
    "You can copy it or take a screenshot. You can show it to an adult as it is, or paste it in next time to pick up where you left off. Hidamari doesn't save this note.",
  wrapUpKeepPrivate:
    "Hidamari doesn't save this note. If you don't want someone at home to find it, skip the screenshot and the copy, and remember just the one line that matters most. If you want to show a safe adult, just show them this screen. There are people to talk to at school or on a children's line too.",
  wrapUpDanger:
    "If you're in danger right now, call 110 (police) or 119 (ambulance). There are people you can talk to here, too.",
  wrapUpSupport: "You don't have to hold this alone. There are people you can talk to here.",
  wrapUpFriend:
    "You don't have to carry worry about a friend alone. A teacher or a children's line can help too.",
  wrapUpFailedSupport: 'If you want to talk to someone now, you can reach them under "Talk to someone".',
  wrapUpCopyAnyway: "Copy anyway",
  wrapUpCopyWarning: "Copying can leave it where others can see, too.",
  wrapUpCopy: "Copy",
  wrapUpCopied: "Copied",
  wrapUpFailed: "I couldn't make the note right now. Please try again in a little while.",
  sentenceSeparator: " ",
  restingCrisisChat: "If calling feels hard, some of them take chat.",
  draftKept: "What you wrote is still in the box.",
  unavailableWithSupport:
    'Hidamari can\'t reply right now. Please try again in a little while; the contacts under "Talk to someone" are there for you in the meantime.',
};

export const MESSAGES: Readonly<Record<Locale, Messages>> = { ja, en };
export type { Messages };

/** The UI language from the browser's preferences (FR2): English if it comes before any Japanese. */
export function localeFromLanguages(languages: readonly string[]): Locale {
  for (const language of languages) {
    const primary = language.toLowerCase().split("-")[0];
    if (primary === "ja") return "ja";
    if (primary === "en") return "en";
  }
  return "ja";
}
