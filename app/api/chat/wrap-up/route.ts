import { getRoot, type Root } from "@/composition/root";
import { isTooLongOnly, wrapUpRequestSchema, type WrapUpResponse } from "@/core/contracts/chat";
import { errorResponse, MAX_BODY_BYTES, readLimited } from "../../_http/request";

// POST /api/chat/wrap-up (03 §4): the teen's きもちメモ, as JSON. Nothing is saved or logged (FR13.6,
// NFR-P1); errors are codes the client turns into calm words (FR9).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES)
    return errorResponse(413, "too_long");

  let body: unknown;
  try {
    const text = await readLimited(request);
    if (text === "too_long") return errorResponse(413, "too_long");
    body = JSON.parse(text);
  } catch {
    return errorResponse(400, "invalid_request");
  }
  const parsed = wrapUpRequestSchema.safeParse(body);
  if (!parsed.success) {
    return isTooLongOnly(parsed.error)
      ? errorResponse(413, "too_long")
      : errorResponse(400, "invalid_request");
  }

  try {
    const result = await root.wrapUp({
      request: parsed.data,
      signal: request.signal,
      headers: request.headers,
    });
    switch (result.kind) {
      case "memo": {
        const response: WrapUpResponse = {
          kimochiMemo: result.kimochiMemo,
          ...(result.care ? { care: result.care } : {}),
        };
        return new Response(JSON.stringify(response), {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      }
      case "not_available":
        return errorResponse(400, "invalid_request");
      case "rate_limited":
        return errorResponse(429, "rate_limited", { retryAfterSeconds: result.retryAfterSeconds });
      case "resting":
      case "paused":
        // Never 502–504, which CloudFront replaces with its static support page (05 §2).
        return errorResponse(429, result.kind);
      case "unavailable":
        return errorResponse(500, "upstream_unavailable");
    }
  } catch {
    return errorResponse(500, "internal");
  }
}
