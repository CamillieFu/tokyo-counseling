import { describe, expect, it } from "vitest";
import { compileRules, detect, RuleSetError, verifyExamples, type RuleDefinition } from "@/core/safety/rules";

const fixture: RuleDefinition[] = [
  {
    kind: "match",
    id: "self-harm-direct",
    signal: "self_harm",
    anyOf: ["死にたい", "自殺", "kill myself", "suicid*"],
    examples: { match: ["もう死にたい"], noMatch: ["死ぬほど笑った"] },
  },
  {
    kind: "match",
    id: "self-harm-relief",
    signal: "self_harm",
    anyOf: ["楽になりたい"],
    alsoAnyOf: ["つらい", "しんどい", "疲れた"],
    examples: { match: ["しんどい。楽になりたい"], noMatch: ["早く仕事終わって楽になりたい"] },
  },
  {
    kind: "match",
    id: "danger-now",
    signal: "danger",
    anyOf: ["飛び降り"],
    examples: { match: ["今から飛び降りる"], noMatch: [] },
  },
  {
    kind: "exclusion",
    id: "news-about-suicide",
    cancels: "self-harm-direct",
    anyOf: ["ニュース", "記事"],
    noneOf: ["私", "僕", "自分"],
    examples: {
      cancels: ["自殺のニュースを見た"],
      doesNotCancel: ["自殺のニュースを見て、私も死にたくなった"],
    },
  },
];

const rules = compileRules(fixture);

describe("detect", () => {
  it("matches Japanese phrases anywhere, after normalisation (spaces, elongation)", () => {
    expect(detect("もう 死に たーい…", rules).signals).toEqual(["self_harm"]);
  });

  it("treats kanji and kana spellings as different phrases, so rules must list both", () => {
    expect(detect("もうしにたい", rules).signals).toEqual([]);
  });

  it("matches katakana written phrases the same as hiragana input", () => {
    const katakana = compileRules([
      {
        kind: "match",
        id: "cut",
        signal: "self_harm",
        anyOf: ["リスカ"],
        examples: { match: [], noMatch: [] },
      },
    ]);
    expect(detect("りすかしちゃった", katakana).signals).toEqual(["self_harm"]);
  });

  it("matches Latin phrases only on word boundaries", () => {
    expect(detect("I want to kill myself", rules).signals).toEqual(["self_harm"]);
    expect(detect("skill myselfish", rules).signals).toEqual([]);
  });

  it("treats a trailing * as a prefix match", () => {
    expect(detect("thinking about suicide", rules).signals).toEqual(["self_harm"]);
    expect(detect("suicidal thoughts", rules).signals).toEqual(["self_harm"]);
  });

  it("requires a phrase from alsoAnyOf when the rule has one", () => {
    expect(detect("つらい、楽になりたい", rules).signals).toEqual(["self_harm"]);
    expect(detect("早く楽になりたい", rules).signals).toEqual([]);
  });

  it("reports every rule that fired", () => {
    expect(detect("自殺したい。今から飛び降りる", rules)).toEqual({
      signals: ["danger", "self_harm"],
      ruleIds: ["danger-now", "self-harm-direct"],
    });
  });
});

describe("exclusion rules", () => {
  it("cancel their target rule when their context matches", () => {
    expect(detect("自殺のニュースを見た", rules).signals).toEqual([]);
  });

  it("do not cancel when a first-person marker is present", () => {
    expect(detect("自殺のニュースを見て、自分もつらい", rules).signals).toEqual(["self_harm"]);
  });

  it("never cancel a different rule", () => {
    // The news exclusion only targets self-harm-direct; the relief rule still fires.
    expect(detect("自殺の記事。しんどい、楽になりたい", rules).signals).toEqual(["self_harm"]);
    expect(detect("自殺の記事。しんどい、楽になりたい", rules).ruleIds).toEqual(["self-harm-relief"]);
  });
});

const match = (id: string, signal: "self_harm" | "danger" = "self_harm"): RuleDefinition => ({
  kind: "match",
  id,
  signal,
  anyOf: ["x"],
  examples: { match: [], noMatch: [] },
});

describe("compileRules validation", () => {
  it("rejects duplicate rule IDs", () => {
    expect(() => compileRules([match("a"), match("a")])).toThrow(RuleSetError);
  });

  it("rejects an exclusion whose target doesn't exist", () => {
    expect(() =>
      compileRules([
        {
          kind: "exclusion",
          id: "e",
          cancels: "missing",
          anyOf: ["y"],
          examples: { cancels: [], doesNotCancel: [] },
        },
      ]),
    ).toThrow("unknown rule");
  });

  it("rejects an exclusion on a danger rule (06 §4)", () => {
    expect(() =>
      compileRules([
        match("d", "danger"),
        {
          kind: "exclusion",
          id: "e",
          cancels: "d",
          anyOf: ["y"],
          examples: { cancels: [], doesNotCancel: [] },
        },
      ]),
    ).toThrow("danger");
  });

  it("rejects a phrase that normalises to nothing", () => {
    expect(() => compileRules([{ ...match("a"), anyOf: ["  ​ "] } as RuleDefinition])).toThrow("empty");
  });
});

describe("verifyExamples", () => {
  it("passes for a consistent rule set", () => {
    expect(verifyExamples(rules)).toEqual([]);
  });

  it("reports a match example that doesn't match and a noMatch example that does", () => {
    const broken = compileRules([
      {
        kind: "match",
        id: "r",
        signal: "self_harm",
        anyOf: ["死にたい"],
        examples: { match: ["消えたい"], noMatch: ["死にたい"] },
      },
    ]);
    expect(verifyExamples(broken)).toEqual([
      'r: expected to match "消えたい"',
      'r: expected not to match "死にたい"',
    ]);
  });

  it("reports an exclusion example whose target rule doesn't even match", () => {
    const broken = compileRules([
      match("t"),
      {
        kind: "exclusion",
        id: "e",
        cancels: "t",
        anyOf: ["y"],
        examples: { cancels: ["zzz"], doesNotCancel: [] },
      },
    ]);
    expect(verifyExamples(broken)).toEqual([
      'e: target rule t does not match "zzz", so the example proves nothing',
    ]);
  });
});
