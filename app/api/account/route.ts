import {
  createAccountRequestSchema,
  deleteAccountRequestSchema,
  renameRequestSchema,
} from "@/core/contracts/account";
import {
  accountsFor,
  bodyOf,
  clearedCookie,
  noStore,
  readCookie,
  SESSION_COOKIE,
  sessionCookie,
  SIGN_UP_COOKIE,
} from "../_http/account";
import { errorResponse } from "../_http/request";

// The account (03 §5): created by the consent screen, then viewed, renamed or deleted with everything.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The consent screen's answer: needs the pending sign-up cookie, all four consents and 18+. */
export async function POST(request: Request): Promise<Response> {
  const accounts = accountsFor(request, { change: true });
  if (accounts instanceof Response) return accounts;
  const body = await bodyOf(request, createAccountRequestSchema);
  if (body instanceof Response) return body;
  try {
    const secure = accounts.secureCookies;
    const result = await accounts.createAccount(
      readCookie(request, SIGN_UP_COOKIE, secure),
      body,
      readCookie(request, SESSION_COOKIE, secure),
    );
    if (result.kind === "no_pending_sign_up") return errorResponse(401, "signed_out");
    return noStore(201, undefined, [
      sessionCookie(result.sessionToken, secure),
      clearedCookie(SIGN_UP_COOKIE, secure),
    ]);
  } catch {
    return errorResponse(500, "internal");
  }
}

export async function GET(request: Request): Promise<Response> {
  const accounts = accountsFor(request, { change: false });
  if (accounts instanceof Response) return accounts;
  try {
    const account = await accounts.getAccount(readCookie(request, SESSION_COOKIE, accounts.secureCookies));
    return account ? noStore(200, account) : errorResponse(401, "signed_out");
  } catch {
    return errorResponse(500, "internal");
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const accounts = accountsFor(request, { change: true });
  if (accounts instanceof Response) return accounts;
  const body = await bodyOf(request, renameRequestSchema);
  if (body instanceof Response) return body;
  try {
    const renamed = await accounts.rename(
      readCookie(request, SESSION_COOKIE, accounts.secureCookies),
      body.nickname,
    );
    return renamed ? noStore(204) : errorResponse(401, "signed_out");
  } catch {
    return errorResponse(500, "internal");
  }
}

/** Delete everything (FR11.6): `{ "confirm": true }` and a sign-in within the day, so a stray request can't. */
export async function DELETE(request: Request): Promise<Response> {
  const accounts = accountsFor(request, { change: true });
  if (accounts instanceof Response) return accounts;
  const body = await bodyOf(request, deleteAccountRequestSchema);
  if (body instanceof Response) return body;
  try {
    const result = await accounts.deleteEverything(
      readCookie(request, SESSION_COOKIE, accounts.secureCookies),
    );
    if (result !== "deleted") return errorResponse(401, result);
    return noStore(204, undefined, [clearedCookie(SESSION_COOKIE, accounts.secureCookies)]);
  } catch {
    // Nothing was deleted (one transaction): the screen offers a retry (04 §9).
    return errorResponse(500, "internal");
  }
}
