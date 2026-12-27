import { describe, expect, it } from "vitest";
import {
  accountViewSchema,
  CONSENT_DOCUMENT_VERSIONS,
  CONSENT_KINDS,
  createAccountRequestSchema,
  deleteAccountRequestSchema,
  renameRequestSchema,
  signInPath,
  signOutRequestSchema,
} from "@/core/contracts/account";

const all = CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSIONS[kind] }));
const valid = { adultConfirmed: true, locale: "ja", consents: all };
const accepts = (body: object) => createAccountRequestSchema.safeParse(body).success;

describe("the consent screen's answer (FR11.4)", () => {
  it("needs 18+, the screen's language and every consent, each to its current document", () => {
    expect(accepts(valid)).toBe(true);
    expect(accepts({ ...valid, adultConfirmed: false })).toBe(false);
    expect(accepts({ ...valid, locale: "fr" })).toBe(false);
    expect(accepts({ ...valid, locale: undefined })).toBe(false);
    expect(accepts({ ...valid, consents: all.slice(1) })).toBe(false);
    expect(accepts({ ...valid, consents: all.map((c) => ({ ...c, documentVersion: "2020-01" })) })).toBe(
      false,
    );
  });

  it("keeps a nickname to 30 characters, and treats a blank one as none", () => {
    const parse = (nickname: string) => createAccountRequestSchema.safeParse({ ...valid, nickname });
    expect(parse("  ").data?.nickname).toBeNull();
    expect(parse(" みどり ").data?.nickname).toBe("みどり");
    expect(parse("あ".repeat(31)).success).toBe(false);
    expect(renameRequestSchema.safeParse({ nickname: "" }).data?.nickname).toBeNull();
  });

  it.each([
    ["a NUL", "み\u0000どり"],
    ["a newline", "み\nどり"],
    ["a right-to-left override", "み\u202Eどり"],
    ["a zero-width space", "み​どり"],
  ])("refuses a nickname with %s", (_name, nickname) => {
    expect(renameRequestSchema.safeParse({ nickname }).success).toBe(false);
  });

  it("deletes only with an explicit confirmation", () => {
    expect(deleteAccountRequestSchema.safeParse({ confirm: true }).success).toBe(true);
    expect(deleteAccountRequestSchema.safeParse({}).success).toBe(false);
  });

  it("signs out here by default, or everywhere", () => {
    expect(signOutRequestSchema.parse({})).toEqual({});
    expect(signOutRequestSchema.parse({ everywhere: true })).toEqual({ everywhere: true });
    expect(signOutRequestSchema.safeParse({ everywhere: "yes" }).success).toBe(false);
  });
});

describe("the account as the screens read it", () => {
  const view = {
    nickname: null,
    providers: ["dev"],
    consents: [
      { kind: "terms", documentVersion: "2026-12", locale: "ja", acceptedAt: "2026-12-26T00:00:00Z" },
    ],
    keptUntil: "2027-12-26T00:00:00Z",
  };

  it("accepts the shape GET /api/account returns, and refuses an unknown provider", () => {
    expect(accountViewSchema.safeParse(view).success).toBe(true);
    expect(accountViewSchema.safeParse({ ...view, providers: ["facebook"] }).success).toBe(false);
  });

  it("starts each sign-in method at its own path", () => {
    expect(signInPath("dev")).toBe("/api/auth/dev/start");
    expect(signInPath("line")).toBe("/api/auth/line/start");
  });
});
