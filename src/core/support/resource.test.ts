import { describe, expect, it } from "vitest";
import {
  dialDigits,
  isLikelyEnglish,
  isGentle,
  isOnDomain,
  linksToCheck,
  monthsBefore,
  normaliseForMatch,
  selectResources,
  supportResourceListSchema,
  supportResourceSchema,
  toSupportContact,
  verificationProblems,
  type SupportResource,
  type Tier,
} from "@/core/support/resource";

const source = { url: "https://example.jp/page", expectedDomain: "example.jp", expectedText: "0120-000-000" };

function phone(
  id: string,
  shownWhen: SupportResource["shownWhen"],
  { tier = "24h" as Tier, lastVerified = "2026-12-15", languages = ["ja"] } = {},
): SupportResource {
  return {
    id,
    tier,
    channel: "phone",
    phone: "0120-000-000",
    name: { ja: id, en: id },
    hours: { ja: "24時間", en: "24 hours" },
    languages,
    shownWhen,
    source,
    lastVerified,
  };
}

const chatResource: SupportResource = {
  id: "chat",
  tier: "limited",
  channel: "chat",
  link: { url: "https://chat.example.jp/", expectedDomain: "example.jp", expectedText: "Chat" },
  name: { ja: "chat", en: "chat" },
  hours: { ja: "毎日", en: "Daily" },
  languages: ["ja"],
  shownWhen: [["self_harm"]],
  source: { ...source, expectedText: "Example" },
  lastVerified: "2026-12-15",
};

describe("normaliseForMatch and dialDigits", () => {
  it("folds full-width digits, dash variants and a long-vowel mark between digits", () => {
    expect(normaliseForMatch("＃９１１０  番")).toBe("#9110 番");
    expect(normaliseForMatch("0570ー783ー556")).toBe("0570-783-556");
    expect(normaliseForMatch("0120‑279–889")).toBe("0120-279-889");
    expect(normaliseForMatch("ラーメン")).toBe("ラーメン");
  });

  it("compares phone numbers by digits", () => {
    expect(dialDigits("0120-0-78310")).toBe(dialDigits("0120078310"));
  });
});

describe("supportResourceSchema", () => {
  it("accepts a phone entry, a short dial code, a hand-checked number and a chat entry", () => {
    expect(supportResourceSchema.safeParse(phone("a", [["always"]])).success).toBe(true);
    const shortCode = {
      ...phone("b", [["always"]]),
      phone: "#8008",
      source: { ...source, expectedText: "＃８００８" },
    };
    expect(supportResourceSchema.safeParse(shortCode).success).toBe(true);
    const byHand = { ...phone("c", [["always"]]), source: { ...source, expectedText: "Name" } };
    expect(supportResourceSchema.safeParse({ ...byHand, numberCheckedByHand: true }).success).toBe(true);
    expect(supportResourceSchema.safeParse(chatResource).success).toBe(true);
  });

  it.each<[string, unknown]>([
    [
      "a phone number its source page isn't checked for",
      { ...phone("a", [["always"]]), source: { ...source, expectedText: "Name" } },
    ],
    ["a non-https link", { ...phone("a", [["always"]]), source: { ...source, url: "http://example.jp/" } }],
    [
      "a url that isn't on its expected domain",
      { ...phone("a", [["always"]]), source: { ...source, url: "https://evil.example.com/" } },
    ],
    ["a phone number with letters", { ...phone("a", [["always"]]), phone: "0120-HELP" }],
    ["an unknown trigger", phone("a", [["weekends" as "always"]])],
    ["an unknown tier", { ...phone("a", [["always"]]), tier: "sometimes" }],
    ["an empty clause", phone("a", [[]])],
    ["a phone entry carrying a link", { ...phone("a", [["always"]]), link: { ...source } }],
    ["a chat entry without a link", { ...chatResource, link: undefined }],
    ["a malformed date", phone("a", [["always"]], { lastVerified: "15/12/2026" })],
    ["an id too long for the token", phone("a".repeat(33), [["always"]])],
  ])("rejects %s", (_name, entry) => {
    expect(supportResourceSchema.safeParse(entry).success).toBe(false);
  });
});

describe("supportResourceListSchema", () => {
  it("rejects duplicate ids", () => {
    const list = [phone("a", [["always"]]), phone("a", [["teen"]])];
    expect(supportResourceListSchema.safeParse(list).success).toBe(false);
  });

  it("rejects a list with nothing always shown (FR5)", () => {
    expect(supportResourceListSchema.safeParse([phone("teen", [["teen"]])]).success).toBe(false);
  });
});

describe("selectResources", () => {
  const list: SupportResource[] = [
    phone("limited-topic", [["abuse"]], { tier: "limited" }),
    phone("always-24h", [["always"]]),
    phone("emergency", [["always"]], { tier: "emergency" }),
    phone("abuse-24h", [["abuse"]]),
    phone("teen-abuse-24h", [["abuse"], ["teen", "abuse"]]),
    phone("english-limited", [["english"]], { tier: "limited", languages: ["en"] }),
    phone("adult-only", [["harm_to_others", "adult"]], { tier: "limited" }),
  ];
  const base = { flags: [], teen: false, english: false } as const;

  it("shows only always-shown contacts when nothing is flagged, emergency first", () => {
    expect(selectResources(list, base)).toEqual(["emergency", "always-24h"]);
  });

  it("orders by tier, then topic before always-shown, then list order", () => {
    expect(selectResources(list, { ...base, flags: ["abuse"] })).toEqual([
      "emergency",
      "abuse-24h",
      "teen-abuse-24h",
      "always-24h",
      "limited-topic",
    ]);
  });

  it("puts a teen clause ahead of a plain topic clause in teen mode", () => {
    expect(selectResources(list, { ...base, flags: ["abuse"], teen: true }).slice(0, 3)).toEqual([
      "emergency",
      "teen-abuse-24h",
      "abuse-24h",
    ]);
  });

  it("puts every line an English speaker can talk to right after emergency, never above it", () => {
    expect(selectResources(list, { ...base, english: true })).toEqual([
      "emergency",
      "english-limited",
      "always-24h",
    ]);
  });

  it("keeps 24-hour lines first for everyone else", () => {
    expect(selectResources(list, base).slice(0, 2)).toEqual(["emergency", "always-24h"]);
  });

  it("shows an adult-only contact only outside teen mode", () => {
    expect(selectResources(list, { ...base, flags: ["harm_to_others"] })).toContain("adult-only");
    expect(selectResources(list, { ...base, flags: ["harm_to_others"], teen: true })).not.toContain(
      "adult-only",
    );
  });
});

describe("the gentle card (a passive wish to disappear)", () => {
  const list: SupportResource[] = [
    phone("emergency", [["always"]], { tier: "emergency" }),
    phone("listening-24h", [["despair"], ["self_harm"]]),
    phone("english-limited", [["english"]], { tier: "limited", languages: ["en"] }),
  ];

  it("is gentle only for an adult whose every flag is despair", () => {
    expect(isGentle(["despair"], false)).toBe(true);
    expect(isGentle([], false)).toBe(false);
    // Never for a teen: 「消えたい」 is how many teens say they're thinking of suicide.
    expect(isGentle(["despair"], true)).toBe(false);
    for (const stronger of ["self_harm", "danger", "abuse", "other_at_risk", "teen_risk"] as const) {
      expect(isGentle(["despair", stronger], false)).toBe(false);
    }
  });

  it("lists the listening lines first and 119/110 after them, still on the list", () => {
    expect(selectResources(list, { flags: ["despair"], teen: false, english: false, gentle: true })).toEqual([
      "listening-24h",
      "emergency",
    ]);
  });

  it("for an English speaker: English-capable lines, then the rest, then 119/110", () => {
    expect(selectResources(list, { flags: ["despair"], teen: false, english: true, gentle: true })).toEqual([
      "english-limited",
      "listening-24h",
      "emergency",
    ]);
  });
});

describe("English contacts", () => {
  it.each([
    ["I don't want to be here anymore", true],
    ["help me", true],
    ["もう疲れた", false],
    ["www", false],
    ["ok", false],
    ["shinitai", false],
    ["TELLって英語だけ?", false],
    ["😢", false],
  ])("isLikelyEnglish(%j) → %s", (text, expected) => {
    expect(isLikelyEnglish(text)).toBe(expected);
  });
});

describe("isOnDomain", () => {
  it.each([
    ["https://example.jp/a", true],
    ["https://www.example.jp/a", true],
    ["https://notexample.jp/a", false],
    ["https://example.jp.evil.com/a", false],
  ])("%s → %s", (url, expected) => {
    expect(isOnDomain(url, "example.jp")).toBe(expected);
  });
});

describe("linksToCheck", () => {
  it("lists each source, plus the link of chat and web entries", () => {
    const ids = linksToCheck([phone("p", [["always"]]), chatResource]).map((entry) => entry.id);
    expect(ids).toEqual(["p/source", "chat/source", "chat/link"]);
  });
});

describe("verification dates (6-month freshness)", () => {
  it("clamps to the end of a shorter month", () => {
    expect(monthsBefore("2026-08-31", 6)).toBe("2026-02-28");
    expect(monthsBefore("2028-08-31", 6)).toBe("2028-02-29");
    expect(monthsBefore("2026-12-15", 6)).toBe("2026-06-15");
  });

  it("flags entries older than 6 months, not those exactly 6 months old", () => {
    const entries = [
      phone("fresh", [["always"]], { lastVerified: "2026-06-15" }),
      phone("stale", [["always"]], { lastVerified: "2026-06-14" }),
    ];
    expect(verificationProblems(entries, "2026-12-15")).toEqual([
      "stale: last verified 2026-06-14, more than 6 months ago",
    ]);
  });

  it("flags a date in the future, which would otherwise stay fresh for years", () => {
    const entries = [phone("typo", [["always"]], { lastVerified: "2062-12-15" })];
    expect(verificationProblems(entries, "2026-12-15")).toEqual([
      "typo: lastVerified 2062-12-15 is in the future",
    ]);
  });
});

describe("toSupportContact", () => {
  it("gives the browser display fields and the number or link, never the verification metadata", () => {
    expect(toSupportContact(phone("p", [["always"]]))).toEqual({
      id: "p",
      tier: "24h",
      name: { ja: "p", en: "p" },
      hours: { ja: "24時間", en: "24 hours" },
      languages: ["ja"],
      channel: "phone",
      phone: "0120-000-000",
    });
    expect(toSupportContact(chatResource)).toMatchObject({
      channel: "chat",
      url: "https://chat.example.jp/",
    });
    expect(toSupportContact(chatResource)).not.toHaveProperty("source");
  });
});
