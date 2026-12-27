import "@/core/contracts/browser-parsing";
import { accountViewSchema, type AccountView, type CreateAccountRequest } from "@/core/contracts/account";
import { errorBodySchema, type ErrorCode } from "@/core/contracts/chat";

// Talking to the account API (03 §5) from the screens. Every answer becomes an outcome the screen can
// show; nothing here throws, and the session cookie travels on its own (HttpOnly, same origin).

/** What the chat knows about the person: `unknown` when the check itself failed, so it offers nothing. */
export type AccountStatus =
  { kind: "signed_in"; account: AccountView } | { kind: "signed_out" } | { kind: "unknown" };

export type AccountChange = { kind: "done" } | { kind: "failed"; code: ErrorCode | "offline" };

interface Call {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

async function call(
  method: string,
  path: string,
  body: unknown,
  { fetchImpl = fetch, signal }: Call,
): Promise<Response | "offline"> {
  try {
    return await fetchImpl(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch {
    return "offline";
  }
}

/** The code in our error body, or one that fits the status when something else answered. */
async function failureCode(response: Response): Promise<ErrorCode> {
  try {
    const parsed = errorBodySchema.safeParse(await response.json());
    if (parsed.success) return parsed.data.error.code;
  } catch {
    // Not our JSON: a proxy or the platform answered.
  }
  return response.status >= 500 ? "upstream_unavailable" : "internal";
}

async function change(method: string, path: string, body: unknown, options: Call): Promise<AccountChange> {
  const response = await call(method, path, body, options);
  if (response === "offline") return { kind: "failed", code: "offline" };
  if (response.ok) return { kind: "done" };
  return { kind: "failed", code: await failureCode(response) };
}

export async function loadAccount(options: Call = {}): Promise<AccountStatus> {
  const response = await call("GET", "/api/account", undefined, options);
  if (response === "offline") return { kind: "unknown" };
  if (response.status === 401) return { kind: "signed_out" };
  if (!response.ok) return { kind: "unknown" };
  try {
    const parsed = accountViewSchema.safeParse(await response.json());
    return parsed.success ? { kind: "signed_in", account: parsed.data } : { kind: "unknown" };
  } catch {
    return { kind: "unknown" };
  }
}

/** The consent screen's answer; the pending sign-up cookie goes with it. */
export const createAccount = (request: CreateAccountRequest, options: Call = {}) =>
  change("POST", "/api/account", request, options);

export const rename = (nickname: string, options: Call = {}) =>
  change("PATCH", "/api/account", { nickname }, options);

export const signOut = (everywhere: boolean, options: Call = {}) =>
  change("POST", "/api/auth/sign-out", everywhere ? { everywhere: true } : {}, options);

/** Needs a sign-in within the last day; otherwise `recent_sign_in_required`, and the sheet says so. */
export const deleteEverything = (options: Call = {}) =>
  change("DELETE", "/api/account", { confirm: true }, options);
