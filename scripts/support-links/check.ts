import { isOnDomain, type CheckedLink } from "@/core/support/resource";

// The support-links check (NFR-S3, 06 §11): a broken hotline link is the worst page to send someone to.

export const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
export const TIMEOUT_MS = 15_000;
export const RETRIES = 2;

export type LinkResult = { ok: true; finalUrl: string } | { ok: false; reason: string };

export interface CheckDeps {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
}

/** NFKC and collapsed whitespace, so full-width digits on a government page match the list's ASCII. */
export function normaliseText(text: string): string {
  return text.normalize("NFKC").replace(/\s+/g, " ");
}

async function checkOnce(link: CheckedLink, deps: CheckDeps): Promise<LinkResult> {
  let response: Response;
  try {
    response = await deps.fetch(link.url, {
      headers: { "user-agent": BROWSER_USER_AGENT, "accept-language": "ja,en;q=0.8" },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    return { ok: false, reason: `request failed: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (response.status !== 200) return { ok: false, reason: `HTTP ${response.status}` };
  // A fetch that wasn't redirected may report an empty url (and test doubles always do).
  const finalUrl = response.url || link.url;
  if (!isOnDomain(finalUrl, link.expectedDomain)) {
    return { ok: false, reason: `ended on ${new URL(finalUrl).hostname}, not ${link.expectedDomain}` };
  }
  const body = normaliseText(await response.text());
  if (!body.includes(normaliseText(link.expectedText))) {
    return { ok: false, reason: `page no longer contains "${link.expectedText}"` };
  }
  return { ok: true, finalUrl };
}

/** Checks one link, retrying twice with backoff (1 s, then 2 s) so one network blip doesn't fail CI. */
export async function checkLink(link: CheckedLink, deps: CheckDeps): Promise<LinkResult> {
  let result = await checkOnce(link, deps);
  for (let attempt = 1; !result.ok && attempt <= RETRIES; attempt += 1) {
    await deps.sleep(1_000 * attempt);
    result = await checkOnce(link, deps);
  }
  return result;
}
