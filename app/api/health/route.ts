import { getRoot } from "@/composition/root";

// GET /api/health: the load balancer's health check (05 §2) and the image smoke test (05 §11). It
// answers 200 only if the app could serve a chat turn, so a task with missing or unsafe configuration
// (the environment guard refuses it, ADR 0008) never receives traffic. It returns no details.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(): Response {
  const headers = { "content-type": "text/plain", "cache-control": "no-store" };
  try {
    getRoot();
    return new Response("ok", { status: 200, headers });
  } catch {
    return new Response("unavailable", { status: 503, headers });
  }
}
