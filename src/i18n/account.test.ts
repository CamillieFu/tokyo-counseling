import { describe, expect, it } from "vitest";
import { CONSENT_KINDS, PROVIDERS } from "@/core/contracts/account";
import { ACCOUNT_TEXT, PPC_US_URL } from "@/i18n/account";

const { ja, en } = ACCOUNT_TEXT;
const shown = (value: unknown): string[] =>
  typeof value === "string" ? [value] : Object.values(value as object).flatMap(shown);

describe("the account screens' text (FR2, FR11.4)", () => {
  it("has the same keys, the same number of points, and a label per consent and provider", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ja).sort());
    for (const key of ["storedPoints", "providerPoints", "overseasPoints"] as const) {
      expect(en[key]).toHaveLength(ja[key].length);
    }
    for (const text of [ja, en]) {
      expect(Object.keys(text.consentLabels).sort()).toEqual([...CONSENT_KINDS].sort());
      expect(Object.keys(text.signInWith).sort()).toEqual([...PROVIDERS].sort());
      expect(Object.keys(text.providerNames).sort()).toEqual([...PROVIDERS].sort());
    }
  });

  it("puts the deletion day into the kept-until line in both languages", () => {
    expect(ja.keptUntil).toContain("{date}");
    expect(en.keptUntil).toContain("{date}");
  });

  it("names the US and Anthropic, and links to the PPC's page on the US system (legal L5)", () => {
    expect(ja.overseasPoints.join("")).toMatch(/米国のAnthropic/);
    expect(en.overseasPoints.join(" ")).toMatch(/Anthropic in the US/);
    expect(new URL(PPC_US_URL).hostname).toBe("www.ppc.go.jp");
  });

  it("never shows a technical word or a phone number to the person", () => {
    for (const line of shown(ACCOUNT_TEXT)) expect(line).not.toMatch(/error|exception|status|[0-9]{3}-/i);
  });
});
