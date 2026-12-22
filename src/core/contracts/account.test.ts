import { describe, expect, it } from "vitest";
import {
  CONSENT_DOCUMENT_VERSION,
  CONSENT_KINDS,
  createAccountRequestSchema,
  deleteAccountRequestSchema,
  renameRequestSchema,
} from "@/core/contracts/account";

const all = CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSION }));

describe("the consent screen's answer (FR11.4)", () => {
  it("needs 18+ and every consent, to the current documents", () => {
    expect(createAccountRequestSchema.safeParse({ adultConfirmed: true, consents: all }).success).toBe(true);
    expect(createAccountRequestSchema.safeParse({ adultConfirmed: false, consents: all }).success).toBe(
      false,
    );
    expect(
      createAccountRequestSchema.safeParse({ adultConfirmed: true, consents: all.slice(1) }).success,
    ).toBe(false);
    expect(
      createAccountRequestSchema.safeParse({
        adultConfirmed: true,
        consents: all.map((consent) => ({ ...consent, documentVersion: "2020-01" })),
      }).success,
    ).toBe(false);
  });

  it("keeps a nickname to 30 characters, and treats a blank one as none", () => {
    const parse = (nickname: string) =>
      createAccountRequestSchema.safeParse({ adultConfirmed: true, consents: all, nickname });
    expect(parse("  ").data?.nickname).toBeNull();
    expect(parse(" みどり ").data?.nickname).toBe("みどり");
    expect(parse("あ".repeat(31)).success).toBe(false);
    expect(renameRequestSchema.safeParse({ nickname: "" }).data?.nickname).toBeNull();
  });

  it("deletes only with an explicit confirmation", () => {
    expect(deleteAccountRequestSchema.safeParse({ confirm: true }).success).toBe(true);
    expect(deleteAccountRequestSchema.safeParse({}).success).toBe(false);
  });
});
