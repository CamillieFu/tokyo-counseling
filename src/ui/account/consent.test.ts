import { describe, expect, it } from "vitest";
import { CONSENT_KINDS, createAccountRequestSchema } from "@/core/contracts/account";
import {
  createAccountRequest,
  EMPTY_CONSENT_FORM,
  nicknameAccepted,
  readyToSubmit,
  signUpFailure,
  type ConsentForm,
} from "@/ui/account/consent";

const allAgreed = { terms: true, privacy: true, sensitive_data: true, overseas_transfer: true };
const complete: ConsentForm = { adult: true, agreed: allAgreed, nickname: "" };

describe("the consent form (FR11.4)", () => {
  it("starts with nothing ticked, so it can't be sent as it is", () => {
    expect(Object.values(EMPTY_CONSENT_FORM.agreed)).not.toContain(true);
    expect(EMPTY_CONSENT_FORM.adult).toBe(false);
    expect(readyToSubmit(EMPTY_CONSENT_FORM)).toBe(false);
  });

  it("is ready only with 18+ and every consent ticked", () => {
    expect(readyToSubmit(complete)).toBe(true);
    expect(readyToSubmit({ ...complete, adult: false })).toBe(false);
    for (const kind of CONSENT_KINDS) {
      expect(readyToSubmit({ ...complete, agreed: { ...allAgreed, [kind]: false } })).toBe(false);
    }
  });

  it("waits for a nickname the server would accept", () => {
    expect(nicknameAccepted("みどり")).toBe(true);
    expect(nicknameAccepted("")).toBe(true);
    expect(nicknameAccepted("あ".repeat(31))).toBe(false);
    expect(readyToSubmit({ ...complete, nickname: "み‮どり" })).toBe(false);
  });

  it("sends every consent at its current version, in the screen's language, which the server accepts", () => {
    const request = createAccountRequest(complete, "en");
    expect(request).toMatchObject({ adultConfirmed: true, locale: "en" });
    expect(request).not.toHaveProperty("nickname");
    expect(createAccountRequestSchema.safeParse(request).success).toBe(true);
  });

  it("sends a trimmed nickname when there is one", () => {
    expect(createAccountRequest({ ...complete, nickname: "  みどり " }, "ja").nickname).toBe("みどり");
  });

  it.each([
    ["signed_out", "signUpExpired"],
    ["offline", "offline"],
    ["invalid_request", "signUpFailed"],
    ["internal", "signUpFailed"],
  ] as const)("says what a failed %s means", (code, message) => {
    expect(signUpFailure(code)).toBe(message);
  });
});
