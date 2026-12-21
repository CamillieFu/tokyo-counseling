import { signOutRequestSchema } from "@/core/contracts/account";
import { accountsFor, bodyOf, clearedCookie, noStore, readCookie, SESSION_COOKIE } from "../../_http/account";
import { errorResponse } from "../../_http/request";

// Sign out here, or with `{ "everywhere": true }` on every device (03 §5).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const accounts = accountsFor(request, { change: true });
  if (accounts instanceof Response) return accounts;
  const body = await bodyOf(request, signOutRequestSchema, { emptyAllowed: true });
  if (body instanceof Response) return body;
  const secure = accounts.secureCookies;
  try {
    await accounts.signOut(readCookie(request, SESSION_COOKIE, secure), {
      everywhere: body.everywhere ?? false,
    });
    return noStore(204, undefined, [clearedCookie(SESSION_COOKIE, secure)]);
  } catch {
    return errorResponse(500, "internal");
  }
}
