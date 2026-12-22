import {
  accountsFor,
  clearedCookie,
  readCookie,
  SESSION_COOKIE,
  sessionCookie,
  SIGN_UP_COOKIE,
  signUpCookie,
} from "../../../_http/account";
import { errorResponse } from "../../../_http/request";

// The test sign-in (05 §7), for demos: local only, with HIDAMARI_DEV_LOGIN=1; a 404 anywhere else.
// It goes through the same consent screen as a real provider.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const accounts = accountsFor(request, { change: false });
  if (accounts instanceof Response) return accounts;
  if (!accounts.devSignIn) return errorResponse(404, "not_found");
  try {
    const secure = accounts.secureCookies;
    const result = await accounts.signIn(
      { provider: "dev", subject: "demo" },
      readCookie(request, SESSION_COOKIE, secure),
    );
    const headers = new Headers({ "cache-control": "no-store" });
    if (result.kind === "signed_in") {
      headers.set("location", "/");
      headers.append("set-cookie", sessionCookie(result.sessionToken, secure));
      headers.append("set-cookie", clearedCookie(SIGN_UP_COOKIE, secure));
    } else {
      headers.set("location", "/sign-up");
      headers.append("set-cookie", signUpCookie(result.pendingSignUp, secure));
    }
    return new Response(null, { status: 303, headers });
  } catch {
    return errorResponse(500, "internal");
  }
}
