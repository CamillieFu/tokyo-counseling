import type { z } from "zod";
import { getRoot, type AccountsRoot } from "@/composition/root";
import { SESSION_MAX_AGE_MS, PENDING_SIGN_UP_MS } from "@/core/accounts/sessions";
import { errorResponse, readLimited } from "./request";

// Shared by the account routes (03 §5): the accounts feature (absent without a database), the Origin
// check on every change, size-limited JSON bodies, and the two cookies.

export const SESSION_COOKIE = "hidamari_session";
export const SIGN_UP_COOKIE = "hidamari_sign_up";

export function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

/** HttpOnly, SameSite=Lax; Secure outside a local run (locally the site is plain http). */
function cookie(name: string, value: string, maxAgeMs: number, secure: boolean): string {
  const parts = [
    `${name}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export const sessionCookie = (token: string, secure: boolean) =>
  cookie(SESSION_COOKIE, token, SESSION_MAX_AGE_MS, secure);
export const signUpCookie = (sealed: string, secure: boolean) =>
  cookie(SIGN_UP_COOKIE, sealed, PENDING_SIGN_UP_MS, secure);
export const clearedCookie = (name: string, secure: boolean) => cookie(name, "", 0, secure);

/** The accounts feature, or the response to send instead (404 without a database, 403 from elsewhere). */
export function accountsFor(request: Request, { change }: { change: boolean }): AccountsRoot | Response {
  try {
    const root = getRoot();
    if (!root.accounts) return errorResponse(404, "not_found");
    if (change && !root.isAllowedOrigin(request.headers.get("origin"), request.url))
      return errorResponse(403, "forbidden_origin");
    return root.accounts;
  } catch {
    return errorResponse(500, "internal");
  }
}

/** The JSON body, checked against `schema`, or a 400 / 413 response. */
export async function bodyOf<T>(request: Request, schema: z.ZodType<T>): Promise<T | Response> {
  try {
    const text = await readLimited(request);
    if (text === "too_long") return errorResponse(413, "too_long");
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : errorResponse(400, "invalid_request");
  } catch {
    return errorResponse(400, "invalid_request");
  }
}

export function noStore(status: number, body?: unknown, cookies: readonly string[] = []): Response {
  const headers = new Headers({ "cache-control": "no-store" });
  if (body !== undefined) headers.set("content-type", "application/json");
  for (const value of cookies) headers.append("set-cookie", value);
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
}
