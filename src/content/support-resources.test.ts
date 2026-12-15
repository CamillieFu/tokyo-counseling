import { describe, expect, it } from "vitest";
import { SUPPORT_RESOURCES } from "@/content/support-resources";
import { CRISIS_CATEGORIES } from "@/core/safety/rules";
import { selectResources, type SelectionContext } from "@/core/support/resource";

// Guarantees the requirements make about the real list (FR5, FR5.1, FR13.7), in every mode and language.

const contexts: SelectionContext[] = (["ja", "en"] as const).flatMap((locale) =>
  [false, true].flatMap((teen) => [
    { flags: [], teen, locale },
    ...CRISIS_CATEGORIES.map((flag) => ({ flags: [flag], teen, locale })),
  ]),
);

const select = (context: Partial<SelectionContext>) =>
  selectResources(SUPPORT_RESOURCES, { flags: [], teen: false, locale: "ja", ...context });

describe("the support contact list", () => {
  it("always shows 119, 110 and a 24-hour line, whatever the mode, language or flags", () => {
    for (const context of contexts) {
      expect(selectResources(SUPPORT_RESOURCES, context)).toEqual(
        expect.arrayContaining(["emergency-119", "police-110", "inochi-sos"]),
      );
    }
  });

  it("shows 189 whenever abuse is flagged, in every mode (a child may not be detected as one)", () => {
    for (const context of contexts.filter((c) => c.flags.includes("abuse"))) {
      expect(selectResources(SUPPORT_RESOURCES, context)).toContain("jidou-189");
    }
  });

  it("leads with an English-capable line when replies are in English", () => {
    expect(select({ locale: "en" })[0]).toBe("tell-lifeline");
  });

  it("shows children's lines in teen mode", () => {
    expect(select({ teen: true })).toEqual(expect.arrayContaining(["kodomo-sos", "childline"]));
    expect(select({})).not.toContain("childline");
  });

  it("shows legal and debt help when money comes up, in the person's language", () => {
    expect(select({ flags: ["money"] })).toContain("houterasu");
    expect(select({ flags: ["money"], locale: "en" })).toContain("houterasu-multilingual");
  });

  it("shows lines that take calls about someone else when another person is at risk (FR5.1)", () => {
    expect(select({ flags: ["other_at_risk"] })).toEqual(expect.arrayContaining(["yorisoi", "inochi-navi"]));
    expect(select({ flags: ["harm_to_others"] })).toContain("police-9110");
  });

  it("fits in the conversation token: at most 50 ids, each at most 64 characters", () => {
    expect(SUPPORT_RESOURCES.length).toBeLessThanOrEqual(50);
    for (const resource of SUPPORT_RESOURCES) expect(resource.id.length).toBeLessThanOrEqual(64);
  });
});
