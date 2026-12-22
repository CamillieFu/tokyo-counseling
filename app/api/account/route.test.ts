import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountsRoot } from "@/composition/root";
import { CONSENT_DOCUMENT_VERSIONS, CONSENT_KINDS } from "@/core/contracts/account";

// The account routes' own job (03 §5): the Origin check, body validation, status codes and cookies.
// What sign-in and deletion do is tested with the real use cases (src/composition/accounts-flow.test.ts).

const seen: unknown[] = [];
let accounts: AccountsRoot | null;
let rootFails = false;

function stand(overrides: Partial<AccountsRoot> = {}): AccountsRoot {
  return {
    devSignIn: true,
    secureCookies: true,
    signIn: async (_identity, current) => {
      seen.push({ current });
      return { kind: "pending", pendingSignUp: "sealed" };
    },
    createAccount: async (pending, _request, current) => {
      seen.push({ pending, current });
      return pending === "sealed"
        ? { kind: "created", sessionToken: "new-session" }
        : { kind: "no_pending_sign_up" };
    },
    getAccount: async (token) =>
      token === "live"
        ? { nickname: "みどり", providers: ["dev"], consents: [], keptUntil: "2027-12-21T00:00:00.000Z" }
        : null,
    rename: async (token, nickname) => {
      seen.push({ token, nickname });
      return token === "live";
    },
    deleteEverything: async (token) =>
      token === "live" ? "deleted" : token === "stale" ? "recent_sign_in_required" : "signed_out",
    signOut: async (token, options) => {
      seen.push({ token, ...options });
    },
    ...overrides,
  };
}

vi.mock("@/composition/root", () => ({
  getRoot: () => {
    if (rootFails) throw new Error("DATABASE_URL is broken");
    return { accounts, isAllowedOrigin: (origin: string | null) => origin === "http://localhost:3000" };
  },
}));

const account = await import("./route");
const signOut = await import("../auth/sign-out/route");
const devStart = await import("../auth/dev/start/route");

const URL = "http://localhost:3000/api/account";
const CONSENTS = CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSIONS[kind] }));
const SIGN_UP = { adultConfirmed: true, locale: "ja", consents: CONSENTS };

function request(
  method: string,
  body?: unknown,
  { cookie = "", origin = "http://localhost:3000" as string | null } = {},
) {
  const headers: Record<string, string> = { cookie, "content-type": "application/json" };
  if (origin) headers.origin = origin;
  return new Request(URL, {
    method,
    headers,
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

const session = (token: string) => ({ cookie: `__Host-hidamari_session=${token}` });

beforeEach(() => {
  seen.length = 0;
  accounts = stand();
  rootFails = false;
});

describe("POST /api/account (the consent screen's answer)", () => {
  it("creates the account from the pending sign-up, sets the session and clears the sign-up", async () => {
    const response = await account.POST(
      request("POST", SIGN_UP, { cookie: "__Host-hidamari_sign_up=sealed; __Host-hidamari_session=old" }),
    );
    expect(response.status).toBe(201);
    expect(seen).toEqual([{ pending: "sealed", current: "old" }]);
    const cookies = response.headers.getSetCookie();
    expect(cookies[0]).toBe(
      "__Host-hidamari_session=new-session; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure",
    );
    expect(cookies[1]).toMatch(/^__Host-hidamari_sign_up=; .*Max-Age=0/);
  });

  it("refuses without a valid pending sign-up (401), and without every consent (400)", async () => {
    expect((await account.POST(request("POST", SIGN_UP))).status).toBe(401);
    const partial = await account.POST(
      request(
        "POST",
        { ...SIGN_UP, consents: CONSENTS.slice(1) },
        { cookie: "__Host-hidamari_sign_up=sealed" },
      ),
    );
    expect(partial.status).toBe(400);
    expect(seen).toHaveLength(1);
  });

  it.each([
    ["another site", "https://evil.example"],
    ["no Origin header", null],
  ])("refuses a change from %s (403)", async (_name, origin) => {
    expect((await account.POST(request("POST", SIGN_UP, { origin }))).status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it("refuses a body that isn't JSON (400)", async () => {
    expect((await account.POST(request("POST", "{not json"))).status).toBe(400);
  });
});

describe("GET, PATCH and DELETE /api/account", () => {
  it("shows the signed-in account, never cached, and 401 otherwise", async () => {
    const shown = await account.GET(
      request("GET", undefined, { cookie: "other=1; __Host-hidamari_session=live" }),
    );
    expect(shown.status).toBe(200);
    expect(shown.headers.get("cache-control")).toBe("no-store");
    expect(await shown.json()).toMatchObject({ nickname: "みどり", keptUntil: "2027-12-21T00:00:00.000Z" });
    expect((await account.GET(request("GET"))).status).toBe(401);
  });

  it("ignores a Secure session cookie without the __Host- prefix", async () => {
    expect((await account.GET(request("GET", undefined, { cookie: "hidamari_session=live" }))).status).toBe(
      401,
    );
  });

  it("uses plain cookie names on a local run (plain http, no Secure)", async () => {
    accounts = stand({ secureCookies: false });
    expect((await account.GET(request("GET", undefined, { cookie: "hidamari_session=live" }))).status).toBe(
      200,
    );
  });

  it("renames, with a blank nickname meaning none", async () => {
    const response = await account.PATCH(request("PATCH", { nickname: "  " }, session("live")));
    expect(response.status).toBe(204);
    expect(seen).toEqual([{ token: "live", nickname: null }]);
    expect((await account.PATCH(request("PATCH", { nickname: "x" }))).status).toBe(401);
  });

  it("deletes everything only when confirmed, and clears the session cookie", async () => {
    expect((await account.DELETE(request("DELETE", {}, session("live")))).status).toBe(400);
    const deleted = await account.DELETE(request("DELETE", { confirm: true }, session("live")));
    expect(deleted.status).toBe(204);
    expect(deleted.headers.getSetCookie()[0]).toMatch(/^__Host-hidamari_session=; .*Max-Age=0/);
  });

  it.each([
    ["signed out", "", "signed_out"],
    ["signed in over a day ago", "stale", "recent_sign_in_required"],
  ])("refuses deletion when %s (401 %s)", async (_name, token, code) => {
    const response = await account.DELETE(request("DELETE", { confirm: true }, token ? session(token) : {}));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: { code } });
  });

  it.each([
    [
      "POST",
      () => account.POST(request("POST", SIGN_UP, { cookie: "__Host-hidamari_sign_up=sealed" })),
      "createAccount",
    ],
    ["GET", () => account.GET(request("GET", undefined, session("live"))), "getAccount"],
    ["PATCH", () => account.PATCH(request("PATCH", { nickname: "x" }, session("live"))), "rename"],
    [
      "DELETE",
      () => account.DELETE(request("DELETE", { confirm: true }, session("live"))),
      "deleteEverything",
    ],
  ] as const)(
    "answers %s with a calm 500 when the database fails (nothing half-done)",
    async (_m, send, action) => {
      accounts = stand({ [action]: () => Promise.reject(new Error("database down")) });
      const response = await send();
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: { code: "internal" } });
    },
  );
});

describe("without accounts", () => {
  it("is a 404 without a database, and a 500 if the root can't start", async () => {
    accounts = null;
    expect((await account.GET(request("GET"))).status).toBe(404);
    rootFails = true;
    expect((await account.GET(request("GET"))).status).toBe(500);
  });
});

describe("POST /api/auth/sign-out", () => {
  it("ends this session with an empty body, and clears its cookie", async () => {
    const response = await signOut.POST(request("POST", undefined, session("live")));
    expect(response.status).toBe(204);
    expect(seen).toEqual([{ token: "live", everywhere: false }]);
    expect(response.headers.getSetCookie()[0]).toMatch(/^__Host-hidamari_session=; /);
  });

  it("signs out everywhere when asked", async () => {
    await signOut.POST(request("POST", { everywhere: true }, session("live")));
    expect(seen).toEqual([{ token: "live", everywhere: true }]);
  });

  it("refuses a body that isn't the sign-out request (400)", async () => {
    expect((await signOut.POST(request("POST", { everywhere: "yes" }, session("live")))).status).toBe(400);
  });

  it("answers 500 when signing out fails", async () => {
    accounts = stand({ signOut: () => Promise.reject(new Error("database down")) });
    expect((await signOut.POST(request("POST", undefined, session("live")))).status).toBe(500);
  });
});

describe("GET /api/auth/dev/start (the test sign-in)", () => {
  it("sends a new identity to the consent screen with a short-lived sign-up cookie", async () => {
    const response = await devStart.GET(request("GET"));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/sign-up");
    expect(response.headers.getSetCookie()[0]).toMatch(/^__Host-hidamari_sign_up=sealed; .*Max-Age=600/);
  });

  it("signs a known identity straight in, replacing this browser's session", async () => {
    accounts = stand({
      signIn: async (_identity, current) => {
        seen.push({ current });
        return { kind: "signed_in", sessionToken: "s" };
      },
    });
    const response = await devStart.GET(request("GET", undefined, session("old")));
    expect(seen).toEqual([{ current: "old" }]);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.getSetCookie()[0]).toMatch(/^__Host-hidamari_session=s; /);
  });

  it("doesn't exist unless the test sign-in is on (local, HIDAMARI_DEV_LOGIN=1)", async () => {
    accounts = stand({ devSignIn: false });
    expect((await devStart.GET(request("GET"))).status).toBe(404);
  });

  it("answers 500 when sign-in fails", async () => {
    accounts = stand({ signIn: () => Promise.reject(new Error("database down")) });
    expect((await devStart.GET(request("GET"))).status).toBe(500);
  });
});
