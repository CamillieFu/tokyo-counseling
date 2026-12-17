import type { Support } from "@/application/send-message";
import type { ErrorBody, ErrorCode } from "@/core/contracts/chat";

// Shared by the API routes: reading a size-limited body and the error shape (03 §10). A folder whose
// name starts with an underscore is private in the App Router: never a route itself.

/** Well above a full request at the limits (100 messages, mostly Japanese), far below anything abusive. */
export const MAX_BODY_BYTES = 2_000_000;

/** Reads the body, giving up as soon as it passes the limit, so a chunked flood never sits in memory. */
export async function readLimited(request: Request): Promise<string | "too_long"> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return "too_long";
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
}

export function errorResponse(
  status: number,
  code: ErrorCode,
  extra: { retryAfterSeconds?: number; support?: Support; state?: string } = {},
): Response {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  if (extra.retryAfterSeconds !== undefined) headers.set("retry-after", String(extra.retryAfterSeconds));
  const body: ErrorBody = {
    error: { code },
    ...(extra.support ? { support: extra.support } : {}),
    ...(extra.state ? { state: extra.state } : {}),
  };
  return new Response(JSON.stringify(body), { status, headers });
}

export const localeOf = (body: unknown): "ja" | "en" =>
  (body as { locale?: unknown } | null)?.locale === "en" ? "en" : "ja";
