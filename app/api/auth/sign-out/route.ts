import { accountsFor, clearedCookie, noStore, readCookie, SESSION_COOKIE } from "../../_http/account";
import { errorResponse } from "../../_http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const accounts = accountsFor(request, { change: true });
  if (accounts instanceof Response) return accounts;
  try {
    await accounts.signOut(readCookie(request, SESSION_COOKIE));
    return noStore(204, undefined, [clearedCookie(SESSION_COOKIE, accounts.secureCookies)]);
  } catch {
    return errorResponse(500, "internal");
  }
}
