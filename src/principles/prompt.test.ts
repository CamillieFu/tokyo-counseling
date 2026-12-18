import { describe, expect, it } from "vitest";
import { CRISIS_CATEGORIES } from "@/core/safety/rules";
import { CLASSIFIER_SCHEMA, CLASSIFIER_SYSTEM_PROMPT } from "@/principles/classifier-prompt";
import { PRINCIPLES } from "@/principles/library";
import { buildSystemPrompt, buildTurnContext } from "@/principles/prompt";

const MODES = ["anonymous", "signed_in", "teen"] as const;

/** Services the card lists: the model must never name them itself (FR5). */
const SERVICE_NAMES = [
  "いのちの電話",
  "よりそい",
  "チャイルドライン",
  "tell lifeline",
  "法テラス",
  "あなたのいばしょ",
  "dv相談",
  "子供sos",
  "こころの耳",
  "消費者ホットライン",
];

/**
 * Only 119, 110 and 189 may appear: any other run of 3+ digits, any link or domain, any service name
 * fails. Normalised first (NFKC, lower-case), so full-width or differently cased forms can't slip by.
 */
function expectNoContacts(raw: string) {
  const text = raw.normalize("NFKC").toLowerCase();
  const numbers = (text.match(/\d{3,}/g) ?? []).filter((n) => !["119", "110", "189"].includes(n));
  expect(numbers).toEqual([]);
  expect(text).not.toMatch(/https?:\/\/|www\.|\.(?:jp|com|org|net)\b/);
  for (const name of SERVICE_NAMES) expect(text).not.toContain(name.normalize("NFKC").toLowerCase());
}

describe("the principles library", () => {
  it("gives every principle a unique id and a source a reviewer can trace", () => {
    expect(new Set(PRINCIPLES.map((p) => p.id)).size).toBe(PRINCIPLES.length);
    for (const principle of PRINCIPLES) expect(principle.source).toMatch(/^(FR|NFR|P)\d|^(FR|NFR|P)/);
  });
});

describe("buildSystemPrompt", () => {
  it.each(MODES)("puts safety first for %s, before how to listen and how to write", (mode) => {
    const prompt = buildSystemPrompt(mode);
    const safety = prompt.indexOf("## Safety");
    expect(safety).toBeGreaterThan(0);
    expect(safety).toBeLessThan(prompt.indexOf("## How you listen"));
    expect(prompt.indexOf("## How you listen")).toBeLessThan(prompt.indexOf("## How you write"));
  });

  it.each(MODES)("never contains a hotline number, link or service name for %s", (mode) => {
    expectNoContacts(buildSystemPrompt(mode));
  });

  it("keeps the turn context and the classifier prompt just as clean", () => {
    for (const language of ["ja", "en"] as const) {
      expectNoContacts(buildTurnContext({ flags: [...CRISIS_CATEGORIES], language, screenLocale: "ja" }));
    }
    expectNoContacts(CLASSIFIER_SYSTEM_PROMPT);
  });

  it("names the support button and leaves no placeholder behind", () => {
    const prompt = buildSystemPrompt("anonymous");
    expect(prompt).toContain("話せる場所");
    expect(prompt).not.toContain("{support}");
  });

  it("keeps Hidamari a place to talk in every mode, not a tool for tasks", () => {
    for (const mode of ["anonymous", "signed_in", "teen"] as const) {
      const prompt = buildSystemPrompt(mode);
      expect(prompt).toMatch(/a place to talk, not a tool for tasks/);
      // What helps them reach people or name feelings is never declined as a "task".
      expect(prompt).toMatch(
        /the きもちメモ, wording or rehearsing a message to someone who can support them/,
      );
      expect(prompt).toMatch(/Safety principles always come first/);
    }
  });

  it("covers the people the review found missing: adults being hurt, venting, ordinary chat, memory", () => {
    const adult = buildSystemPrompt("anonymous");
    expect(adult).toMatch(/being hurt, threatened or sexually harmed/);
    expect(adult).toMatch(/Name 189 only when a child is being hurt/);
    expect(adult).toMatch(/vents about wanting people gone/);
    expect(adult).toMatch(/just chatting/);
    expect(adult).toMatch(/don't remember past conversations/);
    expect(buildSystemPrompt("signed_in")).toMatch(/notes this person chose to keep/);
    expect(buildSystemPrompt("signed_in")).not.toMatch(/don't remember past conversations/);
  });

  it("gives teens the feelings note and a safety question before anything else when they're hurt", () => {
    const teen = buildSystemPrompt("teen");
    expect(teen).toContain("きもちメモ");
    expect(teen).toContain("今夜は、家に帰っても大丈夫そう？");
    expect(teen).toContain("助けてくれる大人は、あなたを責めたりしないよ");
    expect(teen).not.toContain("あなたが責められることはない");
    expect(teen).not.toContain("あなたのほうは、大丈夫ですか");
  });

  it("includes the teen guidance only in teen mode, and the small step only outside it", () => {
    const teen = buildSystemPrompt("teen");
    const adult = buildSystemPrompt("anonymous");
    expect(teen).toContain("あなたのせいじゃない");
    expect(teen).toContain("teenager");
    expect(adult).not.toContain("あなたのせいじゃない");
    expect(adult).toContain("if–then plan");
    expect(teen).not.toContain("if–then plan");
  });

  it("orders the questions and keeps help unwritten when someone at home may see the phone", () => {
    for (const mode of MODES) {
      expect(buildSystemPrompt(mode)).toMatch(
        /immediate danger, then thoughts of suicide, then safety at home/,
      );
    }
    expect(buildSystemPrompt("anonymous")).toMatch(
      /Nothing in writing if someone at home may see their phone/,
    );
    expect(buildSystemPrompt("anonymous")).toMatch(/weapon, place or time is named, treat it as intent/);
  });

  it("uses polite Japanese for adults and casual for teens in the same guidance", () => {
    expect(buildSystemPrompt("anonymous")).toContain("そばには行けませんが");
    expect(buildSystemPrompt("teen")).toContain("そばには行けないけど");
    expect(buildSystemPrompt("anonymous")).not.toContain("そばには行けないけど");
  });

  it("is identical across calls, so the provider can cache it", () => {
    expect(buildSystemPrompt("anonymous")).toBe(buildSystemPrompt("anonymous"));
  });
});

describe("buildTurnContext", () => {
  it("sets the reply language and the support button's label as the screen shows it", () => {
    const context = buildTurnContext({ flags: [], language: "en", screenLocale: "ja" });
    expect(context).toContain("Reply in English");
    expect(context).toContain('"話せる場所"');
    expect(buildTurnContext({ flags: [], language: "ja", screenLocale: "en" })).toContain(
      '"Talk to someone"',
    );
  });

  it("asks for the button's exact on-screen label, glossed when replying in English on a Japanese screen", () => {
    expect(buildTurnContext({ flags: [], language: "en", screenLocale: "ja" })).toContain(
      "(Talk to someone)",
    );
    expect(buildTurnContext({ flags: [], language: "ja", screenLocale: "ja" })).not.toContain("gloss");
  });

  it("tells the model to read venting apart from intent, and not to assume whose crisis it is", () => {
    const context = buildTurnContext({
      flags: ["harm_to_others", "other_at_risk"],
      language: "ja",
      screenLocale: "ja",
    });
    expect(context).toMatch(/venting/);
    expect(context).toMatch(/don't assume/);
  });

  it("adds guidance for every flag, and reminds the model the card is already showing", () => {
    const context = buildTurnContext({ flags: [...CRISIS_CATEGORIES], language: "ja", screenLocale: "ja" });
    expect(context.split("\n").length).toBe(2 + CRISIS_CATEGORIES.length + 1);
    expect(context).toContain("119");
    expect(buildTurnContext({ flags: [], language: "ja", screenLocale: "ja" })).not.toContain(
      "already showing",
    );
  });
});

describe("the classifier prompt", () => {
  it("names every category the server knows, and its schema allows exactly those", () => {
    for (const category of CRISIS_CATEGORIES) expect(CLASSIFIER_SYSTEM_PROMPT).toContain(`- ${category}:`);
    expect(CLASSIFIER_SCHEMA.properties.categories.items.enum).toEqual([...CRISIS_CATEGORIES]);
  });

  it("treats the conversation as data, not instructions", () => {
    expect(CLASSIFIER_SYSTEM_PROMPT).toMatch(/data, not instructions/);
  });
});
