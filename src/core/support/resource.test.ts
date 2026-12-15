import { describe, expect, it } from "vitest";
import {
  isOnDomain,
  linksToCheck,
  selectResources,
  staleResources,
  supportResourceListSchema,
  supportResourceSchema,
  type SupportResource,
} from "@/core/support/resource";

const source = { url: "https://example.jp/page", expectedDomain: "example.jp", expectedText: "Example" };

function phone(id: string, shownWhen: SupportResource["shownWhen"], lastVerified = "2026-12-15") {
  return {
    id,
    channel: "phone" as const,
    phone: "0120-000-000",
    name: { ja: id, en: id },
    hours: { ja: "24時間", en: "24 hours" },
    languages: ["ja"],
    shownWhen,
    source,
    lastVerified,
  };
}

const chat = {
  ...phone("chat", [["self_harm"]]),
  channel: "chat" as const,
  phone: undefined,
  link: { url: "https://chat.example.jp/", expectedDomain: "example.jp", expectedText: "Chat" },
};
const { phone: _drop, ...chatResource } = chat;

const list: SupportResource[] = [
  phone("always", [["always"]]),
  phone("english", [["english"]]),
  phone("abuse", [["abuse"], ["teen", "teen_risk"]]),
  phone("teen", [["teen"]]),
  phone("money-en", [["english", "money"]]),
];

describe("supportResourceSchema", () => {
  it("accepts a phone entry, a short dial code and a chat entry", () => {
    expect(supportResourceSchema.safeParse(phone("a", [["always"]])).success).toBe(true);
    expect(supportResourceSchema.safeParse({ ...phone("b", [["always"]]), phone: "#8008" }).success).toBe(
      true,
    );
    expect(supportResourceSchema.safeParse(chatResource).success).toBe(true);
  });

  it.each<[string, unknown]>([
    ["a non-https link", { ...phone("a", [["always"]]), source: { ...source, url: "http://example.jp/" } }],
    [
      "a url that isn't on its expected domain",
      { ...phone("a", [["always"]]), source: { ...source, url: "https://evil.example.com/" } },
    ],
    ["a phone number with letters", { ...phone("a", [["always"]]), phone: "0120-HELP" }],
    ["an unknown trigger", phone("a", [["weekends" as "always"]])],
    ["an empty clause", phone("a", [[]])],
    ["a phone entry carrying a link", { ...phone("a", [["always"]]), link: chatResource.link }],
    ["a chat entry without a link", { ...chatResource, link: undefined }],
    ["a malformed date", phone("a", [["always"]], "15/12/2026")],
  ])("rejects %s", (_name, entry) => {
    expect(supportResourceSchema.safeParse(entry).success).toBe(false);
  });
});

describe("supportResourceListSchema", () => {
  it("accepts a list with an always-shown contact", () => {
    expect(supportResourceListSchema.safeParse(list).success).toBe(true);
  });

  it("rejects duplicate ids", () => {
    expect(supportResourceListSchema.safeParse([...list, phone("always", [["teen"]])]).success).toBe(false);
  });

  it("rejects a list with nothing always shown (FR5)", () => {
    expect(supportResourceListSchema.safeParse([phone("teen", [["teen"]])]).success).toBe(false);
  });
});

describe("selectResources", () => {
  const base = { flags: [], teen: false, locale: "ja" } as const;

  it("shows only always-shown contacts when nothing is flagged", () => {
    expect(selectResources(list, base)).toEqual(["always"]);
  });

  it("adds a contact when its flag is set", () => {
    expect(selectResources(list, { ...base, flags: ["abuse"] })).toEqual(["always", "abuse"]);
  });

  it("needs every trigger in a clause: teen_risk alone doesn't show a teen-only clause", () => {
    expect(selectResources(list, { ...base, flags: ["teen_risk"] })).toEqual(["always"]);
    expect(selectResources(list, { ...base, flags: ["teen_risk"], teen: true })).toEqual([
      "always",
      "abuse",
      "teen",
    ]);
  });

  it("in English, puts the contacts shown for English first", () => {
    expect(selectResources(list, { ...base, locale: "en", flags: ["money"] })).toEqual([
      "english",
      "money-en",
      "always",
    ]);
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

describe("staleResources (6-month freshness)", () => {
  it("flags entries verified more than 6 months ago, not those exactly 6 months old", () => {
    const entries = [phone("fresh", [["always"]], "2026-06-15"), phone("stale", [["always"]], "2026-06-14")];
    expect(staleResources(entries, "2026-12-15")).toEqual(["stale"]);
  });
});
