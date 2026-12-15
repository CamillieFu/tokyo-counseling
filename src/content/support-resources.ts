import { supportResourceListSchema, type SupportResource } from "@/core/support/resource";

// Hand-verified contacts (FR5, NFR-S3); how each conflict between sources was resolved is in 06 §11.
// `expectedText` is the number where the page shows it as text, else the service's name.

const VERIFIED = "2026-12-15";

const MHLW_PHONE_LINES = "https://www.mhlw.go.jp/mamorouyokokoro/soudan/tel/";

const resources: SupportResource[] = [
  // ── Always shown ────────────────────────────────────────────────────────────
  {
    id: "emergency-119",
    channel: "phone",
    phone: "119",
    name: { ja: "救急・消防（119）", en: "Ambulance and fire (119)" },
    hours: { ja: "24時間", en: "24 hours" },
    languages: ["ja"],
    shownWhen: [["always"]],
    source: { url: "https://www.fdma.go.jp/", expectedDomain: "fdma.go.jp", expectedText: "消防庁" },
    lastVerified: VERIFIED,
  },
  {
    id: "police-110",
    channel: "phone",
    phone: "110",
    name: { ja: "警察（110）", en: "Police (110)" },
    hours: { ja: "24時間", en: "24 hours" },
    languages: ["ja"],
    shownWhen: [["always"]],
    source: { url: "https://www.npa.go.jp/", expectedDomain: "npa.go.jp", expectedText: "警察庁" },
    lastVerified: VERIFIED,
  },
  {
    id: "inochi-sos",
    channel: "phone",
    phone: "0120-061-338",
    name: { ja: "#いのちSOS", en: "#Inochi SOS (suicide prevention line)" },
    hours: { ja: "24時間・365日、無料", en: "24 hours, every day, free" },
    languages: ["ja"],
    shownWhen: [["always"]],
    source: { url: MHLW_PHONE_LINES, expectedDomain: "mhlw.go.jp", expectedText: "0120-061-338" },
    lastVerified: VERIFIED,
  },

  // ── In English: these lead the card ─────────────────────────────────────────
  {
    id: "tell-lifeline",
    channel: "phone",
    phone: "0800-300-8355",
    name: { ja: "TELL Lifeline（英語）", en: "TELL Lifeline (English)" },
    hours: { ja: "時間はTELLのサイトで確認してください", en: "Hours vary: check TELL's site" },
    note: { ja: "無料", en: "Toll free" },
    languages: ["en"],
    shownWhen: [["english"]],
    source: {
      url: "https://telljp.com/lifeline/",
      expectedDomain: "telljp.com",
      expectedText: "0800-300-8355",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "tell-chat",
    channel: "chat",
    link: { url: "https://telljp.com/lifeline/", expectedDomain: "telljp.com", expectedText: "TELL Chat" },
    name: { ja: "TELL チャット（英語）", en: "TELL Chat (English)" },
    hours: { ja: "時間はTELLのサイトで確認してください", en: "Hours vary: check TELL's site" },
    note: { ja: "13歳以上", en: "Ages 13 and up" },
    languages: ["en"],
    shownWhen: [["english"]],
    source: {
      url: "https://telljp.com/lifeline/",
      expectedDomain: "telljp.com",
      expectedText: "0800-300-8355",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "yorisoi-foreign",
    channel: "phone",
    phone: "0120-279-338",
    name: {
      ja: "よりそいホットライン 外国語による相談",
      en: "Yorisoi Hotline, help in other languages",
    },
    hours: { ja: "毎日 10:00–22:00", en: "Every day, 10:00–22:00" },
    note: {
      ja: "無料。音声ガイダンスで「2」を押してください",
      en: "Free. Press 2 at the recorded message",
    },
    languages: ["en", "zh", "ko", "th", "tl", "es"],
    shownWhen: [["english"]],
    source: {
      url: "https://www.since2011.net/yorisoi/",
      expectedDomain: "since2011.net",
      expectedText: "Helpline for foreign people",
    },
    lastVerified: VERIFIED,
  },

  // ── Self-harm, danger, someone else at risk ─────────────────────────────────
  {
    id: "yorisoi",
    channel: "phone",
    phone: "0120-279-338",
    name: { ja: "よりそいホットライン", en: "Yorisoi Hotline" },
    hours: { ja: "24時間、無料", en: "24 hours, free" },
    note: {
      ja: "家族や友だちのことでも相談できます。福島県からは 0120-279-226",
      en: "You can also call about a family member or friend. From Fukushima: 0120-279-226",
    },
    languages: ["ja"],
    shownWhen: [["self_harm"], ["danger"], ["other_at_risk"], ["harm_to_others"], ["money"]],
    source: { url: MHLW_PHONE_LINES, expectedDomain: "mhlw.go.jp", expectedText: "0120-279-338" },
    lastVerified: VERIFIED,
  },
  {
    id: "inochi-navi",
    channel: "phone",
    phone: "0570-783-556",
    name: { ja: "いのちの電話（ナビダイヤル）", en: "Inochi no Denwa (Navi Dial)" },
    hours: { ja: "毎日 10:00–22:00", en: "Every day, 10:00–22:00" },
    note: { ja: "通話料がかかります", en: "Call charges apply" },
    languages: ["ja"],
    shownWhen: [["self_harm"], ["danger"], ["other_at_risk"]],
    source: {
      url: "https://inochinodenwa.org/",
      expectedDomain: "inochinodenwa.org",
      expectedText: "0570-783-556",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "inochi-free",
    channel: "phone",
    phone: "0120-783-556",
    name: { ja: "いのちの電話（フリーダイヤル）", en: "Inochi no Denwa (free line)" },
    hours: {
      ja: "毎日 16:00–21:00、毎月10日は8:00から翌日8:00まで",
      en: "Every day 16:00–21:00, and from 8:00 on the 10th of each month to 8:00 the next day",
    },
    note: { ja: "無料", en: "Free" },
    languages: ["ja"],
    shownWhen: [["self_harm"], ["danger"], ["other_at_risk"]],
    source: {
      url: "https://inochinodenwa.org/",
      expectedDomain: "inochinodenwa.org",
      expectedText: "0120-783-556",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "anata-no-ibasho",
    channel: "chat",
    link: { url: "https://talkme.jp/", expectedDomain: "talkme.jp", expectedText: "あなたのいばしょ" },
    name: { ja: "あなたのいばしょ（チャット）", en: "Anata no Ibasho (chat)" },
    hours: { ja: "24時間・365日、無料・匿名", en: "24 hours, every day, free and anonymous" },
    languages: ["ja"],
    shownWhen: [["self_harm"], ["danger"], ["other_at_risk"], ["teen_risk"]],
    source: {
      url: "https://www.mhlw.go.jp/mamorouyokokoro/soudan/sns/",
      expectedDomain: "mhlw.go.jp",
      expectedText: "あなたのいばしょ",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "inochi-net",
    channel: "web",
    link: {
      url: "https://netsoudan.inochinodenwa.org/",
      expectedDomain: "inochinodenwa.org",
      expectedText: "いのちの電話",
    },
    name: { ja: "いのちの電話 インターネット相談", en: "Inochi no Denwa online (written messages)" },
    hours: { ja: "受付時間はサイトで確認してください", en: "Check the site for when it's open" },
    languages: ["ja"],
    shownWhen: [["self_harm"]],
    source: {
      url: "https://inochinodenwa.org/",
      expectedDomain: "inochinodenwa.org",
      expectedText: "いのちの電話",
    },
    lastVerified: VERIFIED,
  },

  // ── Children and teens ──────────────────────────────────────────────────────
  {
    id: "kodomo-sos",
    channel: "phone",
    phone: "0120-0-78310",
    name: { ja: "24時間子供SOSダイヤル", en: "24-hour Children's SOS Dial" },
    hours: { ja: "24時間、無料", en: "24 hours, free" },
    languages: ["ja"],
    shownWhen: [["teen"]],
    source: {
      url: "https://www.mext.go.jp/a_menu/shotou/seitoshidou/06112210.htm",
      expectedDomain: "mext.go.jp",
      expectedText: "SOSダイヤル",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "childline",
    channel: "phone",
    phone: "0120-99-7777",
    name: { ja: "チャイルドライン", en: "Childline" },
    hours: {
      ja: "毎日 16:00–21:00（12月29日〜1月3日は休み）",
      en: "Every day 16:00–21:00 (closed 29 December to 3 January)",
    },
    note: { ja: "18歳まで、無料", en: "Up to age 18, free" },
    languages: ["ja"],
    shownWhen: [["teen"]],
    source: {
      url: "https://childline.or.jp/",
      expectedDomain: "childline.or.jp",
      expectedText: "チャイルドライン",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "childline-chat",
    channel: "chat",
    link: {
      url: "https://childline.or.jp/chat/",
      expectedDomain: "childline.or.jp",
      expectedText: "チャイルドライン",
    },
    name: { ja: "チャイルドライン チャット", en: "Childline chat" },
    hours: {
      ja: "月〜土 16:00–21:00、第4日曜 16:00–18:30（12月29日〜1月3日は休み）",
      en: "Monday to Saturday 16:00–21:00, 4th Sunday 16:00–18:30 (closed 29 December to 3 January)",
    },
    note: { ja: "18歳まで", en: "Up to age 18" },
    languages: ["ja"],
    shownWhen: [["teen"]],
    source: {
      url: "https://childline.or.jp/chat/",
      expectedDomain: "childline.or.jp",
      expectedText: "チャイルドライン",
    },
    lastVerified: VERIFIED,
  },

  // ── Abuse ───────────────────────────────────────────────────────────────────
  {
    id: "jidou-189",
    channel: "phone",
    phone: "189",
    name: { ja: "児童相談所虐待対応ダイヤル（189）", en: "Child abuse line (189)" },
    hours: {
      ja: "24時間、無料、名前を言わなくても大丈夫",
      en: "24 hours, free, you don't have to give your name",
    },
    languages: ["ja"],
    // In every mode: a child may not be detected as one (FR5).
    shownWhen: [["abuse"], ["teen", "teen_risk"]],
    source: {
      url: "https://www.cfa.go.jp/policies/jidougyakutai/gyakutai-taiou-dial/",
      expectedDomain: "cfa.go.jp",
      expectedText: "189",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "oyako-line",
    channel: "chat",
    link: {
      url: "https://line.me/R/ti/p/@778asdia",
      expectedDomain: "line.me",
      expectedText: "親子のための相談LINE",
    },
    name: { ja: "親子のための相談LINE", en: "Parent and child LINE consultation" },
    hours: { ja: "時間は住んでいる地域によります", en: "Hours depend on where you live" },
    note: { ja: "電話がむずかしいときに", en: "For when calling is hard" },
    languages: ["ja"],
    shownWhen: [
      ["teen", "abuse"],
      ["teen", "teen_risk"],
    ],
    source: {
      url: "https://www.cfa.go.jp/policies/jidougyakutai/oyako-line",
      expectedDomain: "cfa.go.jp",
      expectedText: "親子のための相談LINE",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "dv-plus",
    channel: "phone",
    phone: "0120-279-889",
    name: { ja: "DV相談＋（プラス）", en: "DV Soudan Plus (domestic violence)" },
    hours: { ja: "24時間、無料", en: "24 hours, free" },
    note: {
      ja: "チャット相談は 12:00–22:00",
      en: "Chat is open 12:00–22:00",
    },
    languages: ["ja"],
    shownWhen: [["abuse"]],
    source: { url: "https://soudanplus.jp/", expectedDomain: "soudanplus.jp", expectedText: "0120-279-889" },
    lastVerified: VERIFIED,
  },
  {
    id: "dv-plus-chat",
    channel: "chat",
    link: { url: "https://form.soudanplus.jp/ja", expectedDomain: "soudanplus.jp", expectedText: "DV相談" },
    name: { ja: "DV相談＋ チャット", en: "DV Soudan Plus chat" },
    hours: { ja: "毎日 12:00–22:00", en: "Every day, 12:00–22:00" },
    languages: ["ja"],
    shownWhen: [["abuse"]],
    source: { url: "https://soudanplus.jp/", expectedDomain: "soudanplus.jp", expectedText: "DV相談" },
    lastVerified: VERIFIED,
  },
  {
    id: "dv-8008",
    channel: "phone",
    phone: "#8008",
    name: { ja: "DV相談ナビ（#8008）", en: "DV Navi (#8008)" },
    hours: { ja: "時間は各地のセンターによります", en: "Hours depend on the local centre" },
    note: {
      ja: "近くの配偶者暴力相談支援センターにつながります",
      en: "Connects you to the nearest domestic violence support centre",
    },
    languages: ["ja"],
    shownWhen: [["abuse"]],
    source: {
      url: "https://www.gender.go.jp/policy/no_violence/e-vaw/soudankikan/01.html",
      expectedDomain: "gender.go.jp",
      expectedText: "#8008",
    },
    lastVerified: VERIFIED,
  },

  // ── Wanting to hurt someone ─────────────────────────────────────────────────
  {
    id: "police-9110",
    channel: "phone",
    phone: "#9110",
    name: { ja: "警察相談専用電話（#9110）", en: "Police advice line (#9110, non-emergency)" },
    hours: {
      ja: "平日 8:30–17:15（都道府県によって違います）",
      en: "Weekdays 8:30–17:15 (varies by prefecture)",
    },
    languages: ["ja"],
    shownWhen: [["harm_to_others"]],
    source: {
      url: "https://www.npa.go.jp/goiken_index.html",
      expectedDomain: "npa.go.jp",
      expectedText: "#9110",
    },
    lastVerified: VERIFIED,
  },

  // ── Money ───────────────────────────────────────────────────────────────────
  {
    id: "houterasu",
    channel: "phone",
    phone: "0570-078374",
    name: { ja: "法テラス（借金・法律の相談）", en: "Houterasu (legal and debt help)" },
    hours: { ja: "平日 9:00–21:00、土曜 9:00–17:00", en: "Weekdays 9:00–21:00, Saturday 9:00–17:00" },
    note: { ja: "通話料がかかります", en: "Call charges apply" },
    languages: ["ja"],
    shownWhen: [["money"]],
    source: {
      url: "https://www.houterasu.or.jp/",
      expectedDomain: "houterasu.or.jp",
      expectedText: "0570-078374",
    },
    lastVerified: VERIFIED,
  },
  {
    id: "houterasu-multilingual",
    channel: "phone",
    phone: "0570-078377",
    name: { ja: "法テラス 多言語情報提供サービス", en: "Houterasu legal information in your language" },
    hours: { ja: "平日 9:00–17:00", en: "Weekdays 9:00–17:00" },
    note: {
      ja: "10言語に対応。IP電話からは 050-3754-5430",
      en: "10 languages. From IP phones: 050-3754-5430",
    },
    languages: ["en"],
    shownWhen: [["english", "money"]],
    source: {
      url: "https://www.houterasu.or.jp/",
      expectedDomain: "houterasu.or.jp",
      expectedText: "0570-078377",
    },
    lastVerified: VERIFIED,
  },
];

/** Validated when the module loads: a malformed entry fails the build and every test, not a user. */
export const SUPPORT_RESOURCES: readonly SupportResource[] = supportResourceListSchema.parse(resources);
