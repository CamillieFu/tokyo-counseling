import { describe, expect, it, vi } from "vitest";
import { CONSENT_DOCUMENT_VERSIONS, CONSENT_KINDS } from "@/core/contracts/account";
import { createAccount, deleteEverything, loadAccount, rename, signOut } from "@/ui/account/account-client";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const respond = (response: Response) => vi.fn<typeof fetch>(async () => response);
const offline = vi.fn<typeof fetch>(async () => {
  throw new TypeError("Failed to fetch");
});
const ok = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
const errorBody = (code: string) => ({ error: { code } });

const account = {
  nickname: "みどり",
  providers: ["dev"],
  consents: [],
  keptUntil: "2027-12-26T00:00:00.000Z",
};

describe("loadAccount", () => {
  it("reads the signed-in account", async () => {
    const fetchImpl = respond(json(200, account));
    await expect(loadAccount({ fetchImpl })).resolves.toEqual({ kind: "signed_in", account });
    expect(fetchImpl).toHaveBeenCalledWith("/api/account", expect.objectContaining({ method: "GET" }));
  });

  it("reads a 401 as signed out", async () => {
    await expect(loadAccount({ fetchImpl: respond(json(401, errorBody("signed_out"))) })).resolves.toEqual({
      kind: "signed_out",
    });
  });

  it.each([
    ["offline", offline],
    ["a server failure", respond(json(500, errorBody("internal")))],
    ["an unexpected shape", respond(json(200, { nickname: 3 }))],
    ["a body that isn't JSON", respond(new Response("<html>", { status: 200 }))],
  ])("knows nothing when %s, so the chat offers nothing", async (_name, fetchImpl) => {
    await expect(loadAccount({ fetchImpl })).resolves.toEqual({ kind: "unknown" });
  });
});

describe("the account changes", () => {
  const request = {
    adultConfirmed: true as const,
    locale: "ja" as const,
    consents: CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSIONS[kind] })),
  };

  it.each([
    ["createAccount", () => createAccount(request, { fetchImpl: ok }), "POST", "/api/account", request],
    ["rename", () => rename("みどり", { fetchImpl: ok }), "PATCH", "/api/account", { nickname: "みどり" }],
    ["signOut here", () => signOut(false, { fetchImpl: ok }), "POST", "/api/auth/sign-out", {}],
    [
      "signOut everywhere",
      () => signOut(true, { fetchImpl: ok }),
      "POST",
      "/api/auth/sign-out",
      { everywhere: true },
    ],
    [
      "deleteEverything",
      () => deleteEverything({ fetchImpl: ok }),
      "DELETE",
      "/api/account",
      { confirm: true },
    ],
  ])("%s sends its JSON and reports done", async (_name, run, method, path, body) => {
    ok.mockClear();
    await expect(run()).resolves.toEqual({ kind: "done" });
    const [calledPath, init] = ok.mock.calls[0] ?? [];
    expect(calledPath).toBe(path);
    expect(init).toMatchObject({ method, headers: { "content-type": "application/json" } });
    expect(JSON.parse(String(init?.body))).toEqual(body);
  });

  it("reports the server's code, such as a sign-in that's too old to delete with", async () => {
    const fetchImpl = respond(json(401, errorBody("recent_sign_in_required")));
    await expect(deleteEverything({ fetchImpl })).resolves.toEqual({
      kind: "failed",
      code: "recent_sign_in_required",
    });
  });

  it("reports offline when the request never reached anyone", async () => {
    await expect(rename("x", { fetchImpl: offline })).resolves.toEqual({ kind: "failed", code: "offline" });
  });

  it.each([
    [502, "upstream_unavailable"],
    [404, "internal"],
  ])("falls back to a code that fits a %i from something else", async (status, code) => {
    const fetchImpl = respond(new Response("<html>", { status }));
    await expect(signOut(false, { fetchImpl })).resolves.toEqual({ kind: "failed", code });
  });
});
