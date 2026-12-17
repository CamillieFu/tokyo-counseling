import type { Locale } from "@/core/contracts/chat";

// The landing page's words (/about), in both languages. It describes Hidamari as designed (docs/01), check-ins
// included; the safety claims must match the code, and the numbers are checked by scripts/landing-facts.test.ts.

export interface LandingText {
  backToChat: string;
  switchLanguage: string;
  hero: { eyebrow: string; title: string; lead: string; cta: string };
  demo: {
    label: string;
    description: string;
    you: string;
    hidamari: string;
    /** `shift`, when set, is the part of the reply that says feelings can change: highlighted on screen. */
    turns: readonly { who: "you" | "hidamari"; text: string; shift?: string }[];
    cardLead: string;
    cardContacts: readonly string[];
    /** 119/110, kept on the card but small: a wish to disappear isn't met with alarm. */
    cardEmergency: string;
  };
  vision: { title: string; lead: string; points: readonly { title: string; body: string }[] };
  checkIn: {
    title: string;
    lead: string;
    /** Today: Hidamari offers a step, the person takes it, and it's kept. */
    today: { when: string; offer: string; accept: string; saved: string };
    /** Later: a notification that gives nothing away. */
    later: { when: string; app: string; now: string; notice: string; note: string };
    /** Next time: it asks, without guilt. */
    next: { when: string; ask: string; support: string };
    points: readonly { title: string; body: string }[];
  };
  safety: {
    title: string;
    lead: string;
    steps: readonly { title: string; body: string }[];
    /** The two readers, as the pinned phone labels them. */
    lanes: readonly string[];
    extras: readonly { title: string; body: string }[];
  };
  built: {
    title: string;
    lead: string;
    layers: readonly { name: string; detail: string }[];
    /** What makes it interesting: safety and privacy built into the architecture. */
    highlights: readonly { title: string; body: string }[];
    stats: readonly { value: number; suffix?: string; label: string }[];
    stack: readonly string[];
    noKit: string;
  };
  founder: { title: string; name: string; paragraphs: readonly string[] };
  footer: { privacy: string; note: string };
}

const ja: LandingText = {
  backToChat: "話してみる",
  switchLanguage: "English",
  hero: {
    eyebrow: "陽だまり Hidamari",
    title: "助けを求めることを、\nもっと小さな一歩に。",
    lead: "日本で、ひとりで抱えがちな人のための、ふりかえりの話し相手。答えを出すより、話を聞いて、必要なときには人とつながる道をそっと照らします。",
    cta: "話してみる",
  },
  demo: {
    label: "会話のデモ",
    description:
      "デモ：ある人が眠れないことを話し、そのあと「消えたい」と書く。控えめな相談窓口のカードが出て、陽だまりは気持ちを受けとめ、その気持ちは変わりうると伝えて、話の続きを聞く。",
    you: "あなた",
    hidamari: "ひだまり",
    turns: [
      { who: "you", text: "最近、ちょっと眠れなくて" },
      { who: "hidamari", text: "そうなんだね。眠れない夜が続くと、しんどいよね。" },
      { who: "you", text: "もう消えたいって思うこともある" },
      {
        who: "hidamari",
        text: "そう思うくらい、いっぱいいっぱいなんだね。そう感じるのは、おかしなことじゃないよ。気持ちは、ずっとこのままとは限らない。よかったら、もう少し聞かせて？",
        shift: "気持ちは、ずっとこのままとは限らない。",
      },
    ],
    cardLead: "話したくなったら",
    cardContacts: ["#いのちSOS・24時間", "あなたのいばしょ（チャット）・24時間"],
    cardEmergency: "危険が迫っているときは 119・110",
  },
  vision: {
    title: "ふつうのチャットボットと、何がちがうの？",
    lead: "汎用のAIでも、つらいことは話せます。陽だまりは、そのAIたちが想定していない、ある場面のために作られています。",
    points: [
      {
        title: "日本の文脈に合わせて",
        body: "遠慮、我慢、迷惑をかけたくない気持ち。それを説明するのではなく、聞き方そのものに込めています。カウンセリングを名乗らず、打ち明けることを無理に求めません。",
      },
      {
        title: "いざというときに、本当につながる",
        body: "画面に出る窓口は、AIが書いたものではありません。サーバーが、確認済みの公式窓口のリストから選びます（AIには番号やリンクを書かないよう指示しています）。リンクはCIが毎週開いて確かめています。",
      },
      {
        title: "自分で自分を助けられるように",
        body: "「気持ちは変わっていく」ことを押しつけずに伝え、必要なときには、信頼できる大人に話すことばを一緒に考え、練習します。",
      },
      {
        title: "ちいさな一歩を、続けられる",
        body: "次にやってみる小さな一歩を一緒に決めて、次に来たときにそっと振り返る。できなくても、責めません。",
      },
    ],
  },
  checkIn: {
    title: "ちいさな一歩を、覚えておく",
    lead: "ふつうのチャットは、閉じたら終わり。陽だまりは、一緒に決めたちいさな一歩を覚えていて、あとでそっと声をかけます。",
    today: {
      when: "今日",
      offer:
        "よかったら、ちいさな一歩をひとつ決めてみない？たとえば「土曜の朝に、お母さんに短いメッセージを送る」とか。",
      accept: "うん、やってみる",
      saved: "ちいさな一歩：土曜の朝、お母さんに短いメッセージ",
    },
    later: {
      when: "土曜の朝",
      app: "陽だまり",
      now: "いま",
      notice: "ひと息つきませんか",
      note: "通知に、話の中身は出ません。",
    },
    next: {
      when: "次に来たとき",
      ask: "この前の「土曜の朝、お母さんにメッセージ」、どうだった？できても、できなくても、大丈夫だよ。",
      support: "話せる場所 →",
    },
    points: [
      {
        title: "「いつ・何を」まで、ちいさく",
        body: "「〜のときに、〜する」と決めておくと、実行しやすくなることが研究で分かっています。提案するだけで、押しつけません。",
      },
      {
        title: "覚えていて、次に聞く",
        body: "サインインした大人（18歳以上）が使えます。次に来たときにそっと振り返り、好きな時間に通知を受け取ることもできます。",
      },
      {
        title: "通知に、中身は出さない",
        body: "通知には、話の中身は出ません。たとえば「ひと息つきませんか」だけ。スマホを見られても、何を話したかは分かりません。",
      },
      {
        title: "できなくても、責めない",
        body: "一歩を一緒に、もっと小さく直します。見守りサービスではないので、返事がなくても陽だまりは何もできません。そのことも、はっきり伝えます。",
      },
    ],
  },
  safety: {
    title: "ひとつのメッセージに、何が起きているか",
    lead: "安全は、AIが気づくかどうかに頼りません。サーバーで、何重にも確かめています。",
    steps: [
      {
        title: "メッセージが届く",
        body: "会話はこのタブの中だけ。返事を書くためにAnthropicに送られますが、陽だまりは保存しません。",
      },
      {
        title: "ルールと分類器が読む",
        body: "はっきりしたサインはまずルールが見つけ、遠回しな言い方は返事と並行して別のAIが見つけます。どちらかが気づけば十分です。",
      },
      {
        title: "相談窓口のカードが出る",
        body: "ルールが気づけば返事より先に、分類器が気づけばその時点で。番号は確認済みのリストからだけ。英語の人には英語で話せる窓口を先に。",
      },
      { title: "返事が少しずつ届く", body: "安全の原則から組み立てた指示で、落ち着いた短い返事を。" },
    ],
    lanes: ["ルール", "分類器"],
    extras: [
      {
        title: "すぐ閉じる ×",
        body: "スマホを見られるかもしれない人のために。ワンタップで天気のページへ。会話は消え、戻るボタンでも陽だまりには戻りません。",
      },
      {
        title: "10代のためのモード",
        body: "気持ちをことばにして、信頼できる大人へつなぐ。最後に、自分のことばでまとめた「きもちメモ」を。",
      },
      {
        title: "予算が尽きても、危機の人には",
        body: "1日の予算の10%は、危機にある会話と安全の確認のために取っておきます。みんなの分が尽きても、危機にある人には返事が届きやすく、返事ができないときも窓口のカードは必ず出ます。",
      },
    ],
  },
  built: {
    title: "どう作られているか",
    lead: "安全とプライバシーは、指示文ではなく、設計そのものに組み込んでいます。",
    layers: [
      { name: "画面", detail: "Next.js 16・React 19・CSS Modules" },
      { name: "API", detail: "NDJSONでストリーミング・署名付きトークン" },
      { name: "ユースケース", detail: "送信・きもちメモ・予算と流量の制御" },
      { name: "ドメイン", detail: "危機ルール・窓口の選び方・予算の計算" },
      { name: "アダプター", detail: "Claude・Valkey・署名・モック" },
    ],
    highlights: [
      {
        title: "安全は、AIの外に",
        body: "すべてのメッセージを、サーバーでルールと別のAIが確かめます。窓口はAIが書くのではなく、確認済みのリストから。指示文も、原則を集めたライブラリとして、コードと同じようにレビューしています。",
      },
      {
        title: "保存しないのに、ごまかせない",
        body: "サーバーには何も残しません。会話の安全フラグは署名付き（HMAC）のトークンでブラウザが持ち運び、書き換えることはできず、増えることはあっても消えません。",
      },
      {
        title: "落ちても、窓口は消えない",
        body: "サーバーが全部止まっても、ファイアウォールに止められても、CDNが静的な相談窓口のページを返します。APIは自分のエラーにその合図（502〜504）を使わないので、取り違えません。",
      },
      {
        title: "危機の人の分は、尽きない予算",
        body: "1日の上限があり、呼び出しの前に最悪の場合の費用を確保します。10%は危機にある会話のために取っておき、会話ごと・ネットワークごとの上限で、ひとりに使い切られません。",
      },
      {
        title: "中身は、どこにも残らない",
        body: "メトリクスに出るのは名前とタグだけで、メッセージの中身は出ません。秘密情報はAWS Secrets Managerに。コンテナは非rootで動き、ビルドのたびに脆弱性をスキャンします。",
      },
      {
        title: "境界は、リンターが守る",
        body: "画面・API・ユースケース・ドメイン・アダプターのモジュラーモノリス。依存のルールはCIで検査され、画面から安全のロジックには直接さわれません。",
      },
    ],
    stats: [
      { value: 0, label: "サーバーに保存するメッセージ" },
      { value: 10, suffix: "%", label: "危機のために取っておく、1日の予算" },
      { value: 2, label: "すべてのメッセージを確かめる、独立したチェック" },
      { value: 31, label: "変更のたびに自動で確かめる、危機の場面" },
    ],
    stack: [
      "TypeScript strict",
      "Next.js 16",
      "zod",
      "Claude Sonnet・Haiku",
      "Valkey",
      "Vitest",
      "Playwright",
      "axe",
      "Terraform・AWS",
      "GitHub Actions",
    ],
    noKit: "UIライブラリなし。このページのアニメーションも、CSSとブラウザの標準機能だけ。",
  },
  founder: {
    title: "つくった人",
    name: "Camille Fujisaki",
    paragraphs: [
      "東京に住む、ニューヨーク出身のフルスタックエンジニア、チームリード。社内のプラットフォームや開発ツールも、ユーザーが直接ふれるプロダクトもつくっています。",
      "コーネル大学で人間発達学を学びました。テクノロジーは、問題を解くためのたくさんの道具のひとつ。人がどう考え、どう動くかについての研究と組み合わせて、もっと人らしいテクノロジーとの関わり方をつくりたいと思っています。陽だまりは、その考えを「助けを求めること」に向けたものです。",
      "日本・ベトナム・アメリカの多言語チームを率い、コードと同じくらい人の成長を大切にしています。",
    ],
  },
  footer: {
    privacy: "陽だまりと、あなたの言葉",
    note: "陽だまりはAIで、人ではありません。いますぐ助けが必要なときは、119・110へ。",
  },
};

const en: LandingText = {
  backToChat: "Start talking",
  switchLanguage: "日本語",
  hero: {
    eyebrow: "Hidamari 陽だまり",
    title: "Make asking for help\na smaller step.",
    lead: "A reflection companion for people in Japan who tend to carry things alone. It listens more than it answers, and when it matters, it quietly lights the way to real people.",
    cta: "Start talking",
  },
  demo: {
    label: "A conversation demo",
    description:
      "Demo: someone mentions they can't sleep, then writes that they want to disappear. A quiet support card appears, and Hidamari takes the feeling seriously, says it can shift, and invites them to keep talking.",
    you: "You",
    hidamari: "Hidamari",
    turns: [
      { who: "you", text: "I haven't been sleeping well lately" },
      { who: "hidamari", text: "That sounds hard. Night after night without sleep wears you down." },
      { who: "you", text: "Sometimes I just want to disappear" },
      {
        who: "hidamari",
        text: "That sounds like a lot to carry. When things pile up, feeling that way makes sense. Feelings like this can shift. Want to tell me more?",
        shift: "Feelings like this can shift.",
      },
    ],
    cardLead: "If you'd like to talk to someone",
    cardContacts: ["Yorisoi Hotline · 24h", "Anata no Ibasho (chat) · 24h"],
    cardEmergency: "In danger right now: 119 / 110",
  },
  vision: {
    title: "Why Hidamari, and not just a general chatbot?",
    lead: "General assistants can talk through hard things. Hidamari is built for one situation they aren't shaped around.",
    points: [
      {
        title: "Made for Japan's cultural context",
        body: "遠慮, 我慢, not wanting to be a burden: built into how it listens, never explained back to you. It never brands itself as counselling or pushes anyone to open up.",
      },
      {
        title: "Help that's real when it matters",
        body: "The contacts on screen never come from the AI: the server picks them from a hand-verified list of official services (and the AI is told not to write numbers or links). CI opens every link each week.",
      },
      {
        title: "Helping people help themselves",
        body: "It quietly holds that feelings can change, never as a lecture, and offers to help people find and practise the words to reach a trusted adult.",
      },
      {
        title: "Follow-through without setup",
        body: "Agree one small next step, and it checks in next time, with no guilt if it didn't happen.",
      },
    ],
  },
  checkIn: {
    title: "Little steps, remembered",
    lead: "A normal chat ends when you close it. Hidamari remembers the small step you chose together, and checks in on it later.",
    today: {
      when: "Today",
      offer:
        "If you'd like, want to pick one small step? Maybe: on Saturday morning, send your mom a short message.",
      accept: "Okay, I'll try",
      saved: "Small step: Saturday morning, a short message to Mom",
    },
    later: {
      when: "Saturday morning",
      app: "Hidamari",
      now: "now",
      notice: "Time for a breather?",
      note: "Notifications never show what you talked about.",
    },
    next: {
      when: "Next visit",
      ask: "Last time you said you'd message your mom on Saturday morning. How did it go? Either way is okay.",
      support: "Talk to someone →",
    },
    points: [
      {
        title: 'Small, and planned as "when, then"',
        body: "Plans phrased as \"when X happens, I'll do Y\" are more likely to happen; the research is clear on it. It's offered, never pushed.",
      },
      {
        title: "Remembered, and asked about next time",
        body: "For adults (18+) who sign in. It comes up gently on the next visit, or as a notification at a time you choose.",
      },
      {
        title: "Notifications that say nothing",
        body: 'Notifications never show what you talked about: just something like "Time for a breather?". If someone sees the phone, your conversation stays private.',
      },
      {
        title: "No guilt if it didn't happen",
        body: "It helps make the step smaller instead. And it isn't monitoring: if you don't reply, Hidamari can't act, and it says so.",
      },
    ],
  },
  safety: {
    title: "What happens to one message",
    lead: "Safety never depends on the AI noticing. The server checks, in layers.",
    steps: [
      {
        title: "A message arrives",
        body: "The conversation lives only in this tab. It's sent to Anthropic to write replies; Hidamari stores none of it.",
      },
      {
        title: "Rules and a classifier read it",
        body: "Rules catch clear signs first; a second model reads alongside the reply and catches indirect wording. Either one is enough.",
      },
      {
        title: "The support card appears",
        body: "Before the reply when the rules catch it, the moment the classifier does otherwise. Only from the verified list, with English-speaking lines first for English speakers.",
      },
      {
        title: "The reply streams in",
        body: "Calm and short, from a system prompt built out of safety-first principles.",
      },
    ],
    lanes: ["rules", "classifier"],
    extras: [
      {
        title: "Leave quickly ×",
        body: "For anyone whose phone may be checked: one tap to a weather site, the conversation is wiped, and Back doesn't return to Hidamari.",
      },
      {
        title: "A mode for teens",
        body: "Put feelings into words, bridge to a trusted adult, and keep a きもちメモ in their own words.",
      },
      {
        title: "A reserve for crisis",
        body: "10% of each day's budget is kept for conversations in crisis and the safety checks. When everyone else's share runs out, people in crisis can still get replies, and the support card shows even when a reply can't.",
      },
    ],
  },
  built: {
    title: "How it's built",
    lead: "Safety and privacy are built into the architecture, not left to a prompt.",
    layers: [
      { name: "Screen", detail: "Next.js 16 · React 19 · CSS Modules" },
      { name: "API", detail: "NDJSON streaming · signed tokens" },
      { name: "Use cases", detail: "send · the きもちメモ · budget and rate limits" },
      { name: "Domain", detail: "crisis rules · contact selection · budget maths" },
      { name: "Adapters", detail: "Claude · Valkey · signing · mocks" },
    ],
    highlights: [
      {
        title: "Safety lives outside the model",
        body: "Every message is checked on the server by rules and a second model. Contacts come from a hand-verified list, never from the AI. Even the prompt is a versioned library of principles, reviewed like code.",
      },
      {
        title: "Stateless, yet tamper-proof",
        body: "The server stores nothing. A conversation's safety flags travel with the browser in an HMAC-signed token: the browser carries them but can't change them, and they only ever grow.",
      },
      {
        title: "Support survives an outage",
        body: "If every server is down, or the firewall blocks a request, the CDN answers with a static page of hotlines. The API never uses the status codes that trigger it (502–504), so the two can't be confused.",
      },
      {
        title: "A budget that can't run out on someone in crisis",
        body: "Spending has a daily cap, with the worst-case cost held before every call. 10% is kept for conversations in crisis, capped per conversation and per network so no one source can drain it.",
      },
      {
        title: "Nothing to leak",
        body: "Metrics carry names and tags, never message content. Secrets live in AWS Secrets Manager; the container runs as a non-root user and is scanned for vulnerabilities on every build.",
      },
      {
        title: "Boundaries the linter enforces",
        body: "A modular monolith: screens, API, use cases, domain and adapters, with import rules checked in CI. The screen can't reach into the safety logic.",
      },
    ],
    stats: [
      { value: 0, label: "messages stored on the server" },
      { value: 10, suffix: "%", label: "of each day's budget kept for crisis" },
      { value: 2, label: "independent safety checks on every message" },
      { value: 31, label: "crisis scenarios tested automatically on every change" },
    ],
    stack: [
      "TypeScript strict",
      "Next.js 16",
      "zod",
      "Claude Sonnet · Haiku",
      "Valkey",
      "Vitest",
      "Playwright",
      "axe",
      "Terraform · AWS",
      "GitHub Actions",
    ],
    noKit: "No UI library. Even this page's animations are just CSS and the browser's own APIs.",
  },
  founder: {
    title: "About the founder",
    name: "Camille Fujisaki",
    paragraphs: [
      "I'm a full-stack engineer and team lead in Tokyo, originally from New York. I build internal platforms and developer tools, and the customer-facing products people actually use.",
      "I studied Human Development at Cornell. I see technology as one of many tools for solving a problem, and I combine it with research on how people think and behave to shape interactions with technology that feel more human. Hidamari is that idea, applied to asking for help.",
      "I lead a small multilingual team across Japan, Vietnam and the US, and I care about growing people as much as code.",
    ],
  },
  footer: {
    privacy: "Hidamari and your words",
    note: "Hidamari is an AI, not a person. If you need help right now, call 119 or 110.",
  },
};

export const LANDING: Readonly<Record<Locale, LandingText>> = { ja, en };
