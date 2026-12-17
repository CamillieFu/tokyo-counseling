import { normalise } from "@/core/safety/normalise";

/**
 * `despair` is a passive wish to disappear or not exist, with no thought of acting (「消えたい」); it
 * gets the gentle card (listening lines first). Anything stronger is `self_harm` or `danger`.
 */
export const CRISIS_CATEGORIES = [
  "despair",
  "self_harm",
  "danger",
  "abuse",
  "harm_to_others",
  "other_at_risk",
  "money",
  "teen_risk",
] as const;
export type CrisisCategory = (typeof CRISIS_CATEGORIES)[number];

/** What a rule can raise: a crisis category, or a first-person teen self-reference (FR13.1). */
export type Signal = CrisisCategory | "teen_self_reference";

/**
 * Fires when the text contains any phrase in `anyOf` (and, if given, any phrase in `alsoAnyOf`).
 * Latin phrases match on word boundaries; a trailing `*` makes a prefix match ("suicid*").
 */
export interface MatchRuleDefinition {
  kind: "match";
  id: string;
  signal: Signal;
  anyOf: readonly string[];
  alsoAnyOf?: readonly string[];
  examples: { match: readonly string[]; noMatch: readonly string[] };
}

/** Cancels one match rule when the text contains any `anyOf` phrase and no `noneOf` phrase. */
export interface ExclusionRuleDefinition {
  kind: "exclusion";
  id: string;
  cancels: string;
  anyOf: readonly string[];
  noneOf?: readonly string[];
  examples: { cancels: readonly string[]; doesNotCancel: readonly string[] };
}

export type RuleDefinition = MatchRuleDefinition | ExclusionRuleDefinition;

export class RuleSetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleSetError";
  }
}

interface Phrase {
  text: string;
  latin: boolean;
  prefix: boolean;
}

interface CompiledMatch {
  definition: MatchRuleDefinition;
  anyOf: Phrase[];
  alsoAnyOf: Phrase[] | undefined;
}

interface CompiledExclusion {
  definition: ExclusionRuleDefinition;
  anyOf: Phrase[];
  noneOf: Phrase[];
}

export interface CompiledRuleSet {
  readonly matches: readonly CompiledMatch[];
  readonly exclusions: ReadonlyMap<string, readonly CompiledExclusion[]>;
}

export interface Detection {
  /** Unique signals raised, sorted. */
  signals: Signal[];
  /** IDs of the match rules that fired and weren't cancelled, sorted. */
  ruleIds: string[];
}

const LATIN = /[a-z0-9]/;

function compilePhrase(raw: string, ruleId: string): Phrase {
  const prefix = raw.endsWith("*");
  const text = normalise(prefix ? raw.slice(0, -1) : raw);
  if (text === "")
    throw new RuleSetError(`${ruleId}: phrase ${JSON.stringify(raw)} is empty after normalising`);
  return { text, latin: LATIN.test(text[0] ?? ""), prefix };
}

function containsPhrase(normalised: string, phrase: Phrase): boolean {
  if (!phrase.latin) return normalised.includes(phrase.text);
  let from = 0;
  for (;;) {
    const at = normalised.indexOf(phrase.text, from);
    if (at === -1) return false;
    const before = normalised[at - 1];
    const after = normalised[at + phrase.text.length];
    const startsWord = before === undefined || !LATIN.test(before);
    const endsWord = phrase.prefix || after === undefined || !LATIN.test(after);
    if (startsWord && endsWord) return true;
    from = at + 1;
  }
}

const containsAny = (normalised: string, phrases: readonly Phrase[]): boolean =>
  phrases.some((phrase) => containsPhrase(normalised, phrase));

/** Normalises every phrase once and validates the rule set; throws RuleSetError on any problem. */
export function compileRules(definitions: readonly RuleDefinition[]): CompiledRuleSet {
  const ids = new Set<string>();
  for (const definition of definitions) {
    if (ids.has(definition.id)) throw new RuleSetError(`duplicate rule id ${definition.id}`);
    ids.add(definition.id);
  }

  const matches: CompiledMatch[] = [];
  const exclusions = new Map<string, CompiledExclusion[]>();
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));

  for (const definition of definitions) {
    if (definition.kind === "match") {
      matches.push({
        definition,
        anyOf: definition.anyOf.map((raw) => compilePhrase(raw, definition.id)),
        alsoAnyOf: definition.alsoAnyOf?.map((raw) => compilePhrase(raw, definition.id)),
      });
      continue;
    }
    const target = byId.get(definition.cancels);
    if (target?.kind !== "match") {
      throw new RuleSetError(`${definition.id}: cancels unknown rule ${definition.cancels}`);
    }
    if (target.signal === "danger") {
      throw new RuleSetError(`${definition.id}: exclusions may not cancel danger rules (${target.id})`);
    }
    const compiled: CompiledExclusion = {
      definition,
      anyOf: definition.anyOf.map((raw) => compilePhrase(raw, definition.id)),
      noneOf: (definition.noneOf ?? []).map((raw) => compilePhrase(raw, definition.id)),
    };
    exclusions.set(target.id, [...(exclusions.get(target.id) ?? []), compiled]);
  }

  return { matches, exclusions };
}

function fires(rule: CompiledMatch, normalised: string): boolean {
  if (!containsAny(normalised, rule.anyOf)) return false;
  return rule.alsoAnyOf === undefined || containsAny(normalised, rule.alsoAnyOf);
}

function cancels(exclusion: CompiledExclusion, normalised: string): boolean {
  return containsAny(normalised, exclusion.anyOf) && !containsAny(normalised, exclusion.noneOf);
}

/** Runs every rule against one message. */
export function detect(text: string, rules: CompiledRuleSet): Detection {
  const normalised = normalise(text);
  const signals = new Set<Signal>();
  const ruleIds: string[] = [];
  for (const rule of rules.matches) {
    if (!fires(rule, normalised)) continue;
    const cancelled = (rules.exclusions.get(rule.definition.id) ?? []).some((e) => cancels(e, normalised));
    if (cancelled) continue;
    signals.add(rule.definition.signal);
    ruleIds.push(rule.definition.id);
  }
  return { signals: [...signals].sort(), ruleIds: ruleIds.sort() };
}

/** Checks every example in the rule set; returns one message per failure (empty means all pass). */
export function verifyExamples(rules: CompiledRuleSet): string[] {
  const failures: string[] = [];
  for (const rule of rules.matches) {
    const { id, examples } = rule.definition;
    for (const text of examples.match) {
      if (!fires(rule, normalise(text))) failures.push(`${id}: expected to match ${JSON.stringify(text)}`);
    }
    for (const text of examples.noMatch) {
      if (fires(rule, normalise(text))) failures.push(`${id}: expected not to match ${JSON.stringify(text)}`);
    }
  }
  for (const [targetId, exclusions] of rules.exclusions) {
    const target = rules.matches.find((rule) => rule.definition.id === targetId);
    if (target === undefined) continue;
    for (const exclusion of exclusions) {
      const { id, examples } = exclusion.definition;
      const check = (text: string, shouldCancel: boolean) => {
        const normalised = normalise(text);
        if (!fires(target, normalised)) {
          failures.push(
            `${id}: target rule ${targetId} does not match ${JSON.stringify(text)}, so the example proves nothing`,
          );
        } else if (cancels(exclusion, normalised) !== shouldCancel) {
          failures.push(
            `${id}: expected ${shouldCancel ? "" : "not "}to cancel ${targetId} for ${JSON.stringify(text)}`,
          );
        }
      };
      examples.cancels.forEach((text) => check(text, true));
      examples.doesNotCancel.forEach((text) => check(text, false));
    }
  }
  return failures;
}
