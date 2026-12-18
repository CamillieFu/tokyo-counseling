import { z } from "zod";
import { MAX_RESOURCE_IDS, RESOURCE_ID_MAX_LENGTH } from "@/core/contracts/chat";
import type { SupportContact } from "@/core/contracts/support";
import { CRISIS_CATEGORIES, type CrisisCategory } from "@/core/safety/rules";

// SupportResource (02 §B): a hand-verified contact, and the rules for when it's shown (FR5, FR5.1, FR13.7).
// The server picks contacts from this list; the model never chooses or writes a number (FR5).

/** How old a `lastVerified` date may get before CI fails (NFR-S3). */
export const MAX_VERIFIED_AGE_MONTHS = 6;

/**
 * Text as CI compares it: NFKC (full-width digits on government pages become ASCII), every dash
 * variant as "-" (including the katakana long-vowel mark some sites put between digits), and
 * collapsed whitespace. Used for page text, expected text and phone numbers alike.
 */
export function normaliseForMatch(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‐-―−]/g, "-")
    .replace(/(?<=[0-9])ー(?=[0-9])/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** A phone number's digits (and a leading #), so 0120-0-78310 and a tel: link's 0120078310 compare equal. */
export function dialDigits(text: string): string {
  return normaliseForMatch(text).replace(/-/g, "");
}

const localized = z.object({ ja: z.string().min(1), en: z.string().min(1) }).strict();

/**
 * A URL that CI opens (NFR-S3, 06 §11): it must end, after redirects, on `expectedDomain` (or a
 * subdomain) and the page's visible text must contain `expectedText`.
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
 * One condition for showing a contact: `always`; `english` (the person reads or writes English);
 * `teen` (teen mode) or `adult` (not teen mode); or a crisis category when that flag is set.
 */
export const TRIGGERS = ["always", "english", "teen", "adult", ...CRISIS_CATEGORIES] as const;
export type Trigger = (typeof TRIGGERS)[number];

/**
 * Display order, most urgent first: emergency numbers, then lines open 24 hours, then lines with set
 * hours. Nothing outranks 119/110 (FR5), except on the gentle card (`isGentle`): for a passive wish
 * to disappear, the listening lines come first and 119/110 follow, still on the card.
 */
export const TIERS = ["emergency", "24h", "limited"] as const;
export type Tier = (typeof TIERS)[number];

const common = {
  id: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .max(RESOURCE_ID_MAX_LENGTH),
  tier: z.enum(TIERS),
  name: localized,
  /** Shown as written; says so plainly when hours vary or the organisation's own pages disagree. */
  hours: localized,
  note: localized.optional(),
  /** ISO 639-1 codes of the languages the service answers in; unstated means `["ja"]`. */
  languages: z.array(z.string().regex(/^[a-z]{2}$/)).min(1),
  /**
   * When to show it: any one clause (OR) whose triggers all hold (AND).
   * `[["money"], ["english", "money"]]` = when money comes up, or when money comes up in English.
   */
  shownWhen: z.array(z.array(z.enum(TRIGGERS)).min(1)).min(1),
  /** The organisation's or the government's official page that the details were checked against. */
  source: checkedLinkSchema,
  lastVerified: z.iso.date(),
};

export const supportResourceSchema = z.discriminatedUnion("channel", [
  z
    .object({
      ...common,
      channel: z.literal("phone"),
      /** Digits and hyphens, or a leading hash for short dial codes; tap-to-call strips hyphens. */
      phone: z.string().regex(/^#?[0-9]+(-[0-9]+)*$/),
      /**
       * Set only when no official page shows the number as text (it's an image): CI can't prove the
       * number, so it relies on the 6-month hand check alone, and the tests list these entries.
       */
      numberCheckedByHand: z.literal(true).optional(),
    })
    .strict()
    .refine(
      (entry) =>
        entry.numberCheckedByHand === true ||
        dialDigits(entry.source.expectedText).includes(dialDigits(entry.phone)),
      { message: "source.expectedText must contain the phone number, so CI proves the page still shows it" },
    ),
  z.object({ ...common, channel: z.enum(["chat", "web"]), link: checkedLinkSchema }).strict(),
]);
export type SupportResource = z.infer<typeof supportResourceSchema>;

export const supportResourceListSchema = z
  .array(supportResourceSchema)
  .min(1)
  .max(MAX_RESOURCE_IDS)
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
  /** The gentle card (`isGentle`): emergency numbers go after the listening lines, never off the card. */
  gentle?: boolean;
  teen: boolean;
  /** The person reads or writes English: see `wantsEnglishContacts`. */
  english: boolean;
}

/**
 * The gentle card: an adult whose every flag is `despair`, a passive wish to disappear with nothing
 * about acting. One stronger flag (thoughts of suicide, self-harm, danger, abuse, anyone else at risk)
 * makes it urgent, and flags only ever grow, so it stays urgent for the rest of the conversation.
 * Never for a teen: 「消えたい」 is how many teens say they're thinking of suicide.
 */
export function isGentle(flags: readonly CrisisCategory[], teen: boolean): boolean {
  return !teen && flags.length > 0 && flags.every((flag) => flag === "despair");
}

export const JAPANESE_SCRIPT = /[぀-ヿ㐀-鿿ｦ-ﾟ]/;

/**
 * A message written in English: no Japanese script and at least two Latin words, so "help me" counts
 * but "www", "ok" or a single romaji word like "shinitai" don't (the contact list only ever grows).
 */
export function isLikelyEnglish(text: string): boolean {
  return !JAPANESE_SCRIPT.test(text) && (text.match(/[a-z]{2,}/gi) ?? []).length >= 2;
}

function holds(trigger: Trigger, context: SelectionContext): boolean {
  switch (trigger) {
    case "always":
      return true;
    case "english":
      return context.english;
    case "teen":
      return context.teen;
    case "adult":
      return !context.teen;
    default:
      return context.flags.includes(trigger);
  }
}

const CATEGORY_TRIGGERS: ReadonlySet<Trigger> = new Set(CRISIS_CATEGORIES);

/** How specifically a clause fits this person: a clause naming English, then teen, then a topic. */
function clauseRank(clause: readonly Trigger[]): number {
  if (clause.includes("english")) return 0;
  if (clause.includes("teen")) return 1;
  if (clause.some((trigger) => CATEGORY_TRIGGERS.has(trigger))) return 2;
  return 3;
}

/**
 * The contacts to show, in display order: by tier (emergency, 24 hours, set hours), then by how
 * specifically the contact fits (English, teen, topic, always), then list order.
 */
export function selectResources(resources: readonly SupportResource[], context: SelectionContext): string[] {
  const matches: { id: string; group: number; tier: number; rank: number; index: number }[] = [];
  resources.forEach((resource, index) => {
    const ranks = resource.shownWhen
      .filter((clause) => clause.every((trigger) => holds(trigger, context)))
      .map(clauseRank);
    if (ranks.length === 0) return;
    const tier = TIERS.indexOf(resource.tier);
    // For someone who reads English, a line they can talk to comes before one they can't (FR5): after
    // 119/110, every English-capable line, then the Japanese-only ones.
    // On the gentle card, 119/110 come last instead of first (FR5).
    const emergencyGroup = context.gentle ? 3 : 0;
    const group = tier === 0 ? emergencyGroup : context.english && !resource.languages.includes("en") ? 2 : 1;
    matches.push({ id: resource.id, group, tier, rank: Math.min(...ranks), index });
  });
  return matches
    .sort((a, b) => a.group - b.group || a.tier - b.tier || a.rank - b.rank || a.index - b.index)
    .map((match) => match.id);
}

/** Every contact for someone's age and language, whatever was flagged: for a resting or paused screen. */
export function everyContact(
  resources: readonly SupportResource[],
  who: { teen: boolean; english: boolean },
): string[] {
  return selectResources(resources, { flags: [...CRISIS_CATEGORIES], ...who });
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

/** `date` (YYYY-MM-DD) minus `months`, clamped to the end of a shorter month (31 Aug − 6 = 28/29 Feb). */
export function monthsBefore(date: string, months: number): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}

/**
 * Problems with when entries were verified, on `today` (YYYY-MM-DD): older than
 * `MAX_VERIFIED_AGE_MONTHS`, or dated in the future (a typo that would hide an entry from this check).
 */
export function verificationProblems(resources: readonly SupportResource[], today: string): string[] {
  const cutoff = monthsBefore(today, MAX_VERIFIED_AGE_MONTHS);
  return resources.flatMap((resource) => {
    if (resource.lastVerified > today) {
      return [`${resource.id}: lastVerified ${resource.lastVerified} is in the future`];
    }
    if (resource.lastVerified < cutoff) {
      return [`${resource.id}: last verified ${resource.lastVerified}, more than 6 months ago`];
    }
    return [];
  });
}

/** What the browser gets for a contact: display fields only, no verification metadata. */
export function toSupportContact(resource: SupportResource): SupportContact {
  return {
    id: resource.id,
    tier: resource.tier,
    name: resource.name,
    hours: resource.hours,
    ...(resource.note ? { note: resource.note } : {}),
    languages: resource.languages,
    channel: resource.channel,
    ...(resource.channel === "phone" ? { phone: resource.phone } : { url: resource.link.url }),
  };
}
