import type { Support } from "@/application/send-message";
import {
  chatRequestSchema,
  isTooLongOnly,
  type ChatEvent,
  type ErrorBody,
  type ErrorCode,
} from "@/core/contracts/chat";
import { getRoot, type Root } from "@/composition/root";

// POST /api/chat (03 §4): validate, hand the turn to SendMessage, stream its events as NDJSON.
// Never logs or echoes message content (NFR-P1); errors are codes the client turns into calm words (FR9).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Well above a full request at the limits (100 messages, mostly Japanese), far below anything abusive. */
const MAX_BODY_BYTES = 2_000_000;

/** Reads the body, giving up as soon as it passes the limit, so a chunked flood never sits in memory. */
async function readLimited(request: Request): Promise<string | "too_long"> {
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

function errorResponse(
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

function ndjson(events: AsyncGenerator<ChatEvent>, stop: AbortController): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async pull(controller) {
      try {
        const next = await events.next();
        if (next.done) return controller.close();
        controller.enqueue(encoder.encode(`${JSON.stringify(next.value)}\n`));
      } catch {
        // A bug after streaming started: end with a code the client knows, never a stack trace.
        controller.enqueue(encoder.encode(`${JSON.stringify({ type: "error", code: "internal" })}\n`));
        controller.close();
      }
    },
    async cancel() {
      // The person left: abort the model call now (it may be mid-chunk), then end the turn.
      stop.abort();
      await events.return(undefined);
    },
  });
}

const localeOf = (body: unknown): "ja" | "en" =>
  (body as { locale?: unknown } | null)?.locale === "en" ? "en" : "ja";

export async function POST(request: Request): Promise<Response> {
  let root: Root;
  try {
    root = getRoot();
  } catch {
    return errorResponse(500, "internal");
  }
  if (!root.isAllowedOrigin(request.headers.get("origin"), request.url)) {
    return errorResponse(403, "forbidden_origin");
  }
  const tooLong = () => errorResponse(413, "too_long", { support: root.supportForRejected(undefined, "ja") });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return tooLong();

  let body: unknown;
  try {
    const text = await readLimited(request);
    if (text === "too_long") return tooLong();
    body = JSON.parse(text);
  } catch {
    return errorResponse(400, "invalid_request");
  }

  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) {
    if (!isTooLongOnly(parsed.error)) return errorResponse(400, "invalid_request");
    // A desperate message that is simply too long still gets its support card (03 §11).
    return errorResponse(413, "too_long", { support: root.supportForRejected(body, localeOf(body)) });
  }

  const stop = new AbortController();
  try {
    const result = await root.sendMessage({
      request: parsed.data,
      signal: AbortSignal.any([request.signal, stop.signal]),
      headers: request.headers,
    });
    if (result.kind === "rate_limited") {
      return errorResponse(429, "rate_limited", {
        retryAfterSeconds: result.retryAfterSeconds,
        support: result.support,
        state: result.state,
      });
    }
    if (result.kind === "resting") {
      return errorResponse(503, "resting", { support: result.support, state: result.state });
    }
    return new Response(ndjson(result.events, stop), {
      status: 200,
      headers: {
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
      },
    });
  } catch {
    return errorResponse(500, "internal", { support: root.supportForRejected(body, parsed.data.locale) });
  }
}
