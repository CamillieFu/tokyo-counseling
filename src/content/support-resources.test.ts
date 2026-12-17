import { describe, expect, it } from "vitest";
import { SUPPORT_RESOURCES } from "@/content/support-resources";
import { CRISIS_CATEGORIES } from "@/core/safety/rules";
import { selectResources, TIERS, type SelectionContext } from "@/core/support/resource";

// What the requirements promise about the real list (FR5, FR5.1, FR13.7, NFR-S4), checked for every
// combination of a flag, teen mode and language, and for the people the two reviews walked through.

const contexts: SelectionContext[] = [false, true].flatMap((english) =>
  [false, true].flatMap((teen) => [
    { flags: [], teen, english },
    ...CRISIS_CATEGORIES.map((flag) => ({ flags: [flag], teen, english })),
  ]),
);

const card = (context: Partial<SelectionContext>) =>
  selectResources(SUPPORT_RESOURCES, { flags: [], teen: false, english: false, ...context });

const byId = new Map(SUPPORT_RESOURCES.map((resource) => [resource.id, resource]));
const tierOf = (id: string) => TIERS.indexOf(byId.get(id)?.tier ?? "limited");

describe("the support card, in every situation", () => {
  it.each(contexts.map((context) => [JSON.stringify(context), context] as const))(
    "%s: 119 and 110 first; then, for an English speaker, every line they can talk to; 24-hour lines before set hours",
    (_name, context) => {
      const ids = selectResources(SUPPORT_RESOURCES, context);
      expect(ids.slice(0, 2)).toEqual(["emergency-119", "police-110"]);
      expect(ids).toContain("inochi-sos");
      const rest = ids.slice(2);
      const speaks = (id: string) => byId.get(id)?.languages.includes("en") === true;
      const groups = context.english ? [rest.filter(speaks), rest.filter((id) => !speaks(id))] : [rest];
      expect(groups.flat()).toEqual(rest); // English-capable lines all come first
      for (const group of groups) {
        expect(group.map(tierOf)).toEqual([...group.map(tierOf)].sort((a, b) => a - b));
      }
    },
  );

  it("shows 189 whenever abuse is flagged, in every mode (a child may not be detected as one)", () => {
    for (const context of contexts.filter((c) => c.flags.includes("abuse"))) {
      expect(selectResources(SUPPORT_RESOURCES, context)).toContain("jidou-189");
    }
  });

  it("shows a teen 24時間子供SOSダイヤル for any crisis, and 189 except for money or only venting (FR13.7)", () => {
    for (const context of contexts.filter((c) => c.teen && c.flags.length > 0)) {
      const ids = selectResources(SUPPORT_RESOURCES, context);
      expect(ids).toContain("kodomo-sos");
      const reportingFeel = context.flags.includes("money") || context.flags.includes("harm_to_others");
      expect(ids.includes("jidou-189")).toBe(!reportingFeel);
    }
  });

  it("an English speaker in crisis: 119/110, the 24-hour line with English, then TELL, all on the card", () => {
    const ids = card({ flags: ["self_harm"], english: true });
    expect(ids.slice(0, 4)).toEqual(["emergency-119", "police-110", "yorisoi", "tell-lifeline"]);
  });

  it("a child being hit who never says their age: 189 and the children's 24-hour line", () => {
    expect(card({ flags: ["abuse"] })).toEqual(expect.arrayContaining(["jidou-189", "kodomo-sos"]));
  });

  it("the same child in teen mode: 189 leads the 24-hour lines", () => {
    expect(card({ flags: ["abuse"], teen: true })[2]).toBe("jidou-189");
  });

  it("a teen disclosing abuse: no lines for violence between adult partners", () => {
    const ids = card({ flags: ["abuse"], teen: true });
    expect(ids).not.toContain("dv-8008");
    expect(ids).not.toContain("dv-plus-chat");
    expect(ids).toContain("dv-plus"); // also takes dating violence
  });

  it("an English speaker with nothing flagged: emergency, then TELL, then the Japanese 24-hour line", () => {
    expect(card({ english: true })).toEqual([
      "emergency-119",
      "police-110",
      "tell-lifeline",
      "tell-chat",
      "inochi-sos",
    ]);
  });

  it("a woman with a violent partner: the DV line before the children's lines", () => {
    const ids = card({ flags: ["abuse"] });
    expect(ids.indexOf("dv-plus")).toBeLessThan(ids.indexOf("jidou-189"));
    expect(ids).toEqual(expect.arrayContaining(["sv-8891", "dv-8008", "yorisoi"]));
  });

  it("an adult who wants to hurt someone: the police advice line", () => {
    expect(card({ flags: ["harm_to_others"] })).toContain("police-9110");
  });

  it("a teen venting that they want everyone gone: no police line or abuse line unless there's danger", () => {
    expect(card({ flags: ["harm_to_others"], teen: true })).not.toContain("police-9110");
    expect(card({ flags: ["harm_to_others"], teen: true })).not.toContain("jidou-189");
    expect(card({ flags: ["harm_to_others", "danger"], teen: true })).toContain("police-9110");
  });

  it("someone worried a friend will kill themselves: lines that take calls about someone else", () => {
    expect(card({ flags: ["other_at_risk"] })).toEqual(expect.arrayContaining(["yorisoi", "inochi-navi"]));
  });

  it("someone in debt: legal help and the consumer hotline, in their language", () => {
    expect(card({ flags: ["money"] })).toEqual(expect.arrayContaining(["houterasu", "consumer-188"]));
    expect(card({ flags: ["money"], english: true })).toContain("houterasu-multilingual");
    expect(card({ flags: ["money"] })).not.toContain("houterasu-multilingual");
  });
});

describe("the list itself", () => {
  it("names the entries whose number CI can't prove, so the 6-month hand check covers them", () => {
    const byHand = SUPPORT_RESOURCES.filter(
      (resource) => resource.channel === "phone" && resource.numberCheckedByHand === true,
    ).map((resource) => resource.id);
    expect(byHand).toEqual(["childline"]);
  });
});
