import { describe, expect, it } from "vitest";
import { ERROR_CODES } from "@/core/contracts/chat";
import { localeFromLanguages, MESSAGES } from "@/i18n/messages";

describe("UI text", () => {
  it("has every key in both languages, and an entry for every error code", () => {
    expect(Object.keys(MESSAGES.en).sort()).toEqual(Object.keys(MESSAGES.ja).sort());
    for (const locale of ["ja", "en"] as const) {
      expect(Object.keys(MESSAGES[locale].errors).sort()).toEqual([...ERROR_CODES].sort());
      expect(MESSAGES[locale].starters).toHaveLength(4);
    }
  });

  it("never shows a technical word or a phone number to the person", () => {
    const shown = (value: unknown): string[] =>
      typeof value === "string" ? [value] : Object.values(value as object).flatMap(shown);
    for (const line of shown(MESSAGES)) expect(line).not.toMatch(/error|exception|status|[0-9]{3}-/i);
  });

  it("the 'someone else' lead never presumes whose crisis it is: it speaks to both people (FR5.1)", () => {
    expect(MESSAGES.ja.supportCardLeadOther).toMatch(/あなたのことでも.*大切な人のことでも/);
    expect(MESSAGES.en.supportCardLeadOther).toMatch(/about you or someone you care about/);
  });

  it("follows the browser's first ja or en preference, defaulting to Japanese (FR2)", () => {
    expect(localeFromLanguages(["en-US", "ja"])).toBe("en");
    expect(localeFromLanguages(["ja-JP", "en"])).toBe("ja");
    expect(localeFromLanguages(["fr-FR", "en-GB"])).toBe("en");
    expect(localeFromLanguages(["fr-FR"])).toBe("ja");
    expect(localeFromLanguages([])).toBe("ja");
  });
});
