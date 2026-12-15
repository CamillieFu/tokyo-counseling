import { z } from "zod";
import { CRISIS_CATEGORIES, type CrisisCategory } from "@/core/safety/rules";
import type { Locale } from "@/core/contracts/chat";

// SupportResource (02 §B): a hand-verified contact, and the rules for when it's shown (FR5, FR5.1, FR13.7).
// The server picks contacts from this list; the model never chooses or writes a number (FR5).

/** How old a `lastVerified` date may get before CI fails (NFR-S3). */
export const MAX_VERIFIED_AGE_MONTHS = 6;

const localized = z.object({ ja: z.string().min(1), en: z.string().min(1) }).strict();

/**
 * A URL that CI opens (NFR-S3, 06 §11): it must end, after redirects, on `expectedDomain` (or a
 * subdomain) and the page must contain `expectedText`, which catches parked or taken-over domains.
 */
export const checkedLinkSchema = z
  .object({
    url: z.url({ protocol: /^https$/ }),
    expectedDomain: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, "a bare domain such as example.jp"),
    expectedText: z.string().min(2),
  })
  .strict()
  .refine((link) => hostMatches(new URL(link.url).hostname, link.expectedDomain), {
    message: "the url must already be on expectedDomain",
  });
export type CheckedLink = z.infer<typeof checkedLinkSchema>;

/**
 * One condition for showing a contact. `always` is always true; `english` when replies are in English;
 * `teen` in teen mode; a crisis category when that flag is set.
 */
export const TRIGGERS = ["always", "english", "teen", ...CRISIS_CATEGORIES] as const;
export type Trigger = (typeof TRIGGERS)[number];

const isoDate = z.iso.date();

const common = {
  id: z.string().regex(/^[a-z0-9-]{1,64}$/),
  name: localized,
  /** Shown as written; "see the site" when the organisation's own pages disagree. */
  hours: localized,
  note: localized.optional(),
  /** ISO 639-1 codes of the languages the service answers in. */
  languages: z.array(z.string().regex(/^[a-z]{2}$/)).min(1),
  /**
   * When to show it: any one clause (OR) whose triggers all hold (AND).
   * `[["money"], ["english", "money"]]` = when money comes up, or when money comes up in English.
   */
  shownWhen: z.array(z.array(z.enum(TRIGGERS)).min(1)).min(1),
  /** The organisation's or the government's official page that the details were checked against. */
  source: checkedLinkSchema,
  lastVerified: isoDate,
};

export const supportResourceSchema = z.discriminatedUnion("channel", [
  z
    .object({
      ...common,
      channel: z.literal("phone"),
      /** Digits and hyphens, or a leading hash for short dial codes; tap-to-call strips hyphens. */
      phone: z.string().regex(/^#?[0-9]+(-[0-9]+)*$/),
    })
    .strict(),
  z.object({ ...common, channel: z.enum(["chat", "web"]), link: checkedLinkSchema }).strict(),
]);
export type SupportResource = z.infer<typeof supportResourceSchema>;

export const supportResourceListSchema = z
  .array(supportResourceSchema)
  .min(1)
  .max(50) // the conversation token carries at most 50 resource IDs (state.ts)
  .superRefine((resources, ctx) => {
    const seen = new Set<string>();
    for (const resource of resources) {
      if (seen.has(resource.id)) ctx.addIssue({ code: "custom", message: `duplicate id ${resource.id}` });
      seen.add(resource.id);
    }
    if (!resources.some((resource) => resource.shownWhen.some((clause) => clause.includes("always")))) {
      ctx.addIssue({ code: "custom", message: "at least one contact must always be shown (FR5)" });
    }
  });

export interface SelectionContext {
  flags: readonly CrisisCategory[];
  teen: boolean;
  locale: Locale;
}

function holds(trigger: Trigger, context: SelectionContext): boolean {
  switch (trigger) {
    case "always":
      return true;
    case "english":
      return context.locale === "en";
    case "teen":
      return context.teen;
    default:
      return context.flags.includes(trigger);
  }
}

function matchingClauses(resource: SupportResource, context: SelectionContext): Trigger[][] {
  return resource.shownWhen.filter((clause) => clause.every((trigger) => holds(trigger, context)));
}

/**
 * The contacts to show, in display order: list order, except that in English the contacts shown
 * *because* replies are in English lead (FR5: the always-section leads with an English-capable line).
 */
export function selectResources(resources: readonly SupportResource[], context: SelectionContext): string[] {
  const english: string[] = [];
  const rest: string[] = [];
  for (const resource of resources) {
    const clauses = matchingClauses(resource, context);
    if (clauses.length === 0) continue;
    const forEnglish = clauses.some((clause) => clause.includes("english"));
    (forEnglish ? english : rest).push(resource.id);
  }
  return [...english, ...rest];
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** True when a URL's host is `domain` or one of its subdomains (the link check's domain rule). */
export function isOnDomain(url: string, domain: string): boolean {
  return hostMatches(new URL(url).hostname, domain);
}

/** Every URL CI must open for these resources (06 §11): each `source`, and each chat or web `link`. */
export function linksToCheck(resources: readonly SupportResource[]): { id: string; link: CheckedLink }[] {
  return resources.flatMap((resource) => {
    const links = [{ id: `${resource.id}/source`, link: resource.source }];
    if (resource.channel !== "phone") links.push({ id: `${resource.id}/link`, link: resource.link });
    return links;
  });
}

/** Resources whose `lastVerified` is older than `MAX_VERIFIED_AGE_MONTHS` on `today` (YYYY-MM-DD). */
export function staleResources(resources: readonly SupportResource[], today: string): string[] {
  const cutoff = new Date(`${today}T00:00:00Z`);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - MAX_VERIFIED_AGE_MONTHS);
  const cutoffDate = cutoff.toISOString().slice(0, 10);
  return resources.filter((resource) => resource.lastVerified < cutoffDate).map((resource) => resource.id);
}
