import { chatRequestSchema, isTooLongOnly, type ChatEvent } from "@/core/contracts/chat";
import { getRoot, type Root } from "@/composition/root";
import { errorResponse, localeOf, MAX_BODY_BYTES, readLimited } from "../_http/request";

// POST /api/chat (03 §4): validate, hand the turn to SendMessage, stream its events as NDJSON.
// Never logs or echoes message content (NFR-P1); errors are codes the client turns into calm words (FR9).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    if (result.kind === "resting" || result.kind === "paused") {
      // 429, never 502–504: CloudFront shows its static support page for those (05 §2).
      return errorResponse(429, result.kind, { support: result.support, state: result.state });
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
