import { describe, expect, it } from "vitest";
import type { SupportContact } from "@/core/contracts/support";
import { CARD_CONTACTS, cardLayout, emergencyFirst } from "@/ui/chat/support-card";

const contact = (id: string, tier: SupportContact["tier"]): SupportContact => ({
  id,
  tier,
  channel: "phone",
  phone: id === "emergency-119" ? "119" : id === "police-110" ? "110" : "0120-000-000",
  name: { ja: id, en: id },
  hours: { ja: "24時間", en: "24 hours" },
  languages: ["ja"],
});

const all = [
  contact("emergency-119", "emergency"),
  contact("police-110", "emergency"),
  contact("a", "24h"),
  contact("b", "24h"),
  contact("c", "24h"),
  contact("d", "limited"),
];
const contacts = Object.fromEntries(all.map((c) => [c.id, c]));

describe("the support card's layout", () => {
  it("usually shows the first four, 119/110 leading", () => {
    const ids = ["emergency-119", "police-110", "a", "b", "c", "d"];
    expect(cardLayout(ids, contacts, false)).toEqual({
      rows: ["emergency-119", "police-110", "a", "b"],
      emergency: [],
      more: true,
    });
  });

  it("on the gentle card, shows listening lines as rows and keeps 119/110 on the card, however long the list", () => {
    // The server lists 119/110 last for a passive wish; the card must still show them.
    const ids = ["a", "b", "c", "d", "emergency-119", "police-110"];
    const layout = cardLayout(ids, contacts, true);
    expect(layout.rows).toEqual(["a", "b", "c"]);
    expect(layout.rows.length).toBe(CARD_CONTACTS - 1);
    expect(layout.emergency.map((c) => c.phone)).toEqual(["119", "110"]);
    expect(layout.more).toBe(true);
  });

  it("says there's nothing more when the card already shows everything", () => {
    expect(cardLayout(["a", "emergency-119"], contacts, true).more).toBe(false);
  });

  it("puts 119/110 on the usual card whatever order arrived (e.g. a budget event in gentle order)", () => {
    const ids = ["a", "b", "c", "d", "emergency-119", "police-110"];
    expect(cardLayout(ids, contacts, false).rows.slice(0, 2)).toEqual(["emergency-119", "police-110"]);
  });

  it("lists emergency numbers first for the sheet and the support-only screen", () => {
    expect(emergencyFirst(["a", "police-110", "b", "emergency-119"], contacts)).toEqual([
      "police-110",
      "emergency-119",
      "a",
      "b",
    ]);
  });

  it("skips contacts this page doesn't know", () => {
    expect(cardLayout(["unknown", "a"], contacts, false).rows).toEqual(["a"]);
  });
});
