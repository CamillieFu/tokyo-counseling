import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountsRoot } from "@/composition/root";
import { CONSENT_DOCUMENT_VERSION, CONSENT_KINDS } from "@/core/contracts/account";

// The account routes' own job (03 §5): the Origin check, body validation, status codes and cookies.
// What sign-in and deletion do is tested with the real use cases (src/composition/accounts-flow.test.ts).

const seen: { pending?: string; token?: string; nickname?: string | null }[] = [];
let accounts: AccountsRoot | null;
let rootFails = false;

function stand(overrides: Partial<AccountsRoot> = {}): AccountsRoot {
  return {
    devSignIn: true,
    secureCookies: true,
    signIn: async () => ({ kind: "pending", pendingSignUp: "sealed" }),
    createAccount: async (pending) => {
      seen.push({ pending });
      return pending === "sealed"
        ? { kind: "created", sessionToken: "new-session" }
        : { kind: "no_pending_sign_up" };
    },
    getAccount: async (token) =>
      token === "live" ? { nickname: "みどり", providers: ["dev"], consents: [] } : null,
    rename: async (token, nickname) => {
      seen.push({ token, nickname });
      return token === "live";
    },
    deleteEverything: async (token) => token === "live",
    signOut: async (token) => {
      seen.push({ token });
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
const CONSENTS = CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSION }));

function request(method: string, body?: unknown, { cookie = "", origin = "http://localhost:3000" } = {}) {
  return new Request(URL, {
    method,
    headers: { origin, cookie, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

beforeEach(() => {
  seen.length = 0;
  accounts = stand();
  rootFails = false;
});

describe("POST /api/account (the consent screen's answer)", () => {
  it("creates the account from the pending sign-up, sets the session and clears the sign-up", async () => {
    const response = await account.POST(
      request("POST", { adultConfirmed: true, consents: CONSENTS }, { cookie: "hidamari_sign_up=sealed" }),
    );
    expect(response.status).toBe(201);
    const cookies = response.headers.getSetCookie();
    expect(cookies[0]).toMatch(
      /^hidamari_session=new-session; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/,
    );
    expect(cookies[1]).toMatch(/^hidamari_sign_up=; .*Max-Age=0/);
  });

  it("refuses without a valid pending sign-up (401), and without every consent (400)", async () => {
    expect((await account.POST(request("POST", { adultConfirmed: true, consents: CONSENTS }))).status).toBe(
      401,
    );
    const partial = await account.POST(
      request(
        "POST",
        { adultConfirmed: true, consents: CONSENTS.slice(1) },
        { cookie: "hidamari_sign_up=sealed" },
      ),
    );
    expect(partial.status).toBe(400);
    expect(seen).toHaveLength(1);
  });

  it("refuses a change from another site (403) and a body that isn't JSON (400)", async () => {
    expect(
      (
        await account.POST(
          request("POST", { adultConfirmed: true, consents: CONSENTS }, { origin: "https://evil.example" }),
        )
      ).status,
    ).toBe(403);
    expect((await account.POST(request("POST", "{not json"))).status).toBe(400);
  });
});

describe("GET, PATCH and DELETE /api/account", () => {
  it("shows the signed-in account, never cached, and 401 otherwise", async () => {
    const shown = await account.GET(request("GET", undefined, { cookie: "other=1; hidamari_session=live" }));
    expect(shown.status).toBe(200);
    expect(shown.headers.get("cache-control")).toBe("no-store");
    expect(await shown.json()).toMatchObject({ nickname: "みどり" });
    expect((await account.GET(request("GET"))).status).toBe(401);
  });

  it("renames, with a blank nickname meaning none", async () => {
    const response = await account.PATCH(
      request("PATCH", { nickname: "  " }, { cookie: "hidamari_session=live" }),
    );
    expect(response.status).toBe(204);
    expect(seen).toEqual([{ token: "live", nickname: null }]);
    expect((await account.PATCH(request("PATCH", { nickname: "x" }))).status).toBe(401);
  });

  it("deletes everything only when confirmed, and clears the session cookie", async () => {
    expect((await account.DELETE(request("DELETE", {}, { cookie: "hidamari_session=live" }))).status).toBe(
      400,
    );
    const deleted = await account.DELETE(
      request("DELETE", { confirm: true }, { cookie: "hidamari_session=live" }),
    );
    expect(deleted.status).toBe(204);
    expect(deleted.headers.getSetCookie()[0]).toMatch(/^hidamari_session=; .*Max-Age=0/);
    expect((await account.DELETE(request("DELETE", { confirm: true }))).status).toBe(401);
  });

  it("answers 500 when deletion fails (nothing was deleted), so the screen can offer a retry", async () => {
    accounts = stand({ deleteEverything: () => Promise.reject(new Error("database down")) });
    expect(
      (await account.DELETE(request("DELETE", { confirm: true }, { cookie: "hidamari_session=live" })))
        .status,
    ).toBe(500);
  });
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
  it("ends the session and clears its cookie", async () => {
    const response = await signOut.POST(request("POST", undefined, { cookie: "hidamari_session=live" }));
    expect(response.status).toBe(204);
    expect(seen).toEqual([{ token: "live" }]);
    expect(response.headers.getSetCookie()[0]).toMatch(/^hidamari_session=; /);
  });
});

describe("GET /api/auth/dev/start (the test sign-in)", () => {
  it("sends a new identity to the consent screen with a short-lived sign-up cookie", async () => {
    const response = await devStart.GET(request("GET"));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/sign-up");
    expect(response.headers.getSetCookie()[0]).toMatch(/^hidamari_sign_up=sealed; .*Max-Age=600/);
  });

  it("signs a known identity straight in", async () => {
    accounts = stand({ signIn: async () => ({ kind: "signed_in", sessionToken: "s" }) });
    const response = await devStart.GET(request("GET"));
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.getSetCookie()[0]).toMatch(/^hidamari_session=s; /);
  });

  it("doesn't exist unless the test sign-in is on (local, HIDAMARI_DEV_LOGIN=1)", async () => {
    accounts = stand({ devSignIn: false });
    expect((await devStart.GET(request("GET"))).status).toBe(404);
  });
});
