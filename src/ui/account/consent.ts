import {
  CONSENT_DOCUMENT_VERSIONS,
  CONSENT_KINDS,
  renameRequestSchema,
  type ConsentKind,
  type CreateAccountRequest,
} from "@/core/contracts/account";
import type { ErrorCode, Locale } from "@/core/contracts/chat";

// The consent screen's rules (FR11.4): nothing is pre-ticked, every box is required, and the answer
// records the documents' current versions and the language the screen was shown in.

export interface ConsentForm {
  adult: boolean;
  agreed: Readonly<Record<ConsentKind, boolean>>;
  nickname: string;
}

export const EMPTY_CONSENT_FORM: ConsentForm = {
  adult: false,
  agreed: { terms: false, privacy: false, sensitive_data: false, overseas_transfer: false },
  nickname: "",
};

/** The server's own rule (30 characters, nothing invisible), so the screen never sends what it refuses. */
export const nicknameAccepted = (nickname: string) => renameRequestSchema.safeParse({ nickname }).success;

export const readyToSubmit = (form: ConsentForm) =>
  form.adult && CONSENT_KINDS.every((kind) => form.agreed[kind]) && nicknameAccepted(form.nickname);

export function createAccountRequest(form: ConsentForm, locale: Locale): CreateAccountRequest {
  const nickname = form.nickname.trim();
  return {
    adultConfirmed: true,
    locale,
    consents: CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSIONS[kind] })),
    ...(nickname === "" ? {} : { nickname }),
  };
}

/**
 * What a failed sign-up says. `signed_out` means the 10-minute pending sign-up ran out, or the account
 * already exists (a double tap): either way, signing in again is the way on.
 */
export function signUpFailure(code: ErrorCode | "offline"): "signUpExpired" | "offline" | "signUpFailed" {
  if (code === "signed_out") return "signUpExpired";
  if (code === "offline") return "offline";
  return "signUpFailed";
}
