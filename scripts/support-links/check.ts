import { isOnDomain, normaliseForMatch, type CheckedLink } from "@/core/support/resource";

// The support-links check (NFR-S3, 06 §11): a broken hotline link is the worst page to send someone to.

export const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
export const TIMEOUT_MS = 15_000;
export const RETRIES = 2;
export const PER_HOST_CONCURRENCY = 2;

/**
 * `hard`: the link is wrong (gone, moved off its domain, or no longer shows the expected text) and
 * fails CI. `soft`: the site couldn't be judged (timeout, 403, 429, 5xx); a warning, since GitHub's
 * runners are often blocked by Japanese sites and a check that cries wolf gets ignored.
 */
export type LinkResult =
  { ok: true; finalUrl: string } | { ok: false; severity: "hard" | "soft"; reason: string };

export interface CheckDeps {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** What a tag contributes to the readable text: image alt text, and the number of a tap-to-call link. */
function readableParts(tag: string): string {
  const parts = [
    ...tag.matchAll(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/gi),
    ...tag.matchAll(/\bhref\s*=\s*(?:"tel:([^"]*)"|'tel:([^']*)')/gi),
  ];
  const readable = parts.map((match) => match[1] ?? match[2] ?? "").join(" ");
  // Inline tags join text (a word split by furigana markup stays one word); others separate it.
  if (INLINE_TAG.test(tag) && readable === "") return "";
  return ` ${readable} `;
}

const INLINE_TAG = /^<\/?(?:a|abbr|b|bdi|em|font|i|mark|rb|ruby|rp|s|small|span|strong|sub|sup|u|wbr)\b/i;

/**
 * The text a reader sees, including what a screen reader reads (image alt text) and tap-to-call
 * numbers: scripts, styles, comments and other markup removed, entities decoded, then normalised.
 */
export function visibleText(html: string): string {
  const text = html
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<rt\b[^>]*>[\s\S]*?<\/rt\s*>/gi, "")
    .replace(/<[^>]*>/g, readableParts)
    .replace(/&#x([0-9a-f]+);/gi, (entity, hex: string) => fromCodePoint(Number.parseInt(hex, 16), entity))
    .replace(/&#([0-9]+);/g, (entity, dec: string) => fromCodePoint(Number.parseInt(dec, 10), entity))
    .replace(/&([a-z]+);/gi, (entity, name: string) => ENTITIES[name.toLowerCase()] ?? entity);
  return normaliseForMatch(text);
}

/** A numeric entity outside Unicode (malformed HTML) stays as written instead of throwing. */
function fromCodePoint(codePoint: number, entity: string): string {
  return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity;
}

/** The error codes that mean the host doesn't exist any more: an expired or deleted domain. */
const GONE_CODES = new Set(["ENOTFOUND", "EAI_NONAME"]);

function errorCode(error: unknown): string | undefined {
  const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === "string" ? cause.code : undefined;
}

function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = errorCode(error);
  return code ? `${message} (${code})` : message;
}

const SOFT_STATUSES = new Set([403, 408, 425, 429]);

async function checkOnce(link: CheckedLink, deps: CheckDeps): Promise<LinkResult> {
  let response: Response;
  let body: string;
  try {
    response = await deps.fetch(link.url, {
      headers: { "user-agent": BROWSER_USER_AGENT, "accept-language": "ja,en;q=0.8" },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Read inside the try: the timeout also covers the body, and a slow page must not crash the run.
    body = await response.text();
  } catch (error) {
    const gone = GONE_CODES.has(errorCode(error) ?? "");
    return { ok: false, severity: gone ? "hard" : "soft", reason: `request failed: ${describeError(error)}` };
  }
  if (response.status !== 200) {
    const soft = SOFT_STATUSES.has(response.status) || response.status >= 500;
    return { ok: false, severity: soft ? "soft" : "hard", reason: `HTTP ${response.status}` };
  }
  // A fetch that wasn't redirected may report an empty url (and test doubles always do).
  const finalUrl = response.url || link.url;
  if (!isOnDomain(finalUrl, link.expectedDomain)) {
    const reason = `ended on ${new URL(finalUrl).hostname}, not ${link.expectedDomain}`;
    return { ok: false, severity: "hard", reason };
  }
  if (!visibleText(body).includes(normaliseForMatch(link.expectedText))) {
    return { ok: false, severity: "hard", reason: `page no longer shows "${link.expectedText}"` };
  }
  return { ok: true, finalUrl };
}

/**
 * Checks one link. Only soft failures are retried (twice, after 1 s then 2 s): a page that has really
 * changed won't change back in three seconds.
 */
export async function checkLink(link: CheckedLink, deps: CheckDeps): Promise<LinkResult> {
  let result = await checkOnce(link, deps);
  for (let attempt = 1; !result.ok && result.severity === "soft" && attempt <= RETRIES; attempt += 1) {
    await deps.sleep(1_000 * attempt);
    result = await checkOnce(link, deps);
  }
  return result;
}

/** Runs `task` over `items` with at most `limit` in flight per host, and every host in parallel. */
export async function mapPerHost<T extends { link: CheckedLink }, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const queues = new Map<string, number[]>();
  items.forEach((item, index) => {
    const host = new URL(item.link.url).hostname;
    queues.set(host, [...(queues.get(host) ?? []), index]);
  });
  const worker = async (queue: number[]) => {
    for (let index = queue.shift(); index !== undefined; index = queue.shift()) {
      results[index] = await task(items[index] as T);
    }
  };
  await Promise.all(
    [...queues.values()].flatMap((queue) => Array.from({ length: limit }, () => worker(queue))),
  );
  return results;
}
