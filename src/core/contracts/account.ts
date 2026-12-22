import { z } from "zod";

// The account API's shapes (03 §5), shared by the routes and the screens.

export const PROVIDERS = ["line", "apple", "google", "dev"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const CONSENT_KINDS = ["terms", "privacy", "sensitive_data", "overseas_transfer"] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

/** The documents' current version; a new one means asking again before the account is used. */
export const CONSENT_DOCUMENT_VERSION = "2026-12";

export const NICKNAME_MAX = 30;
const nickname = z
  .string()
  .trim()
  .max(NICKNAME_MAX)
  .transform((value) => (value === "" ? null : value));

/** All four consents, to the current documents, and 18+ confirmed (FR11.4, legal L1 and L5). */
export const createAccountRequestSchema = z
  .object({
    adultConfirmed: z.literal(true),
    consents: z
      .array(
        z
          .object({ kind: z.enum(CONSENT_KINDS), documentVersion: z.literal(CONSENT_DOCUMENT_VERSION) })
          .strict(),
      )
      .refine(
        (consents) => CONSENT_KINDS.every((kind) => consents.some((consent) => consent.kind === kind)),
        {
          message: "every consent is required",
        },
      ),
    nickname: nickname.optional(),
  })
  .strict();
export type CreateAccountRequest = z.infer<typeof createAccountRequestSchema>;

export const renameRequestSchema = z.object({ nickname }).strict();

/** A stray request can't delete an account (FR11.6). */
export const deleteAccountRequestSchema = z.object({ confirm: z.literal(true) }).strict();

export interface AccountView {
  nickname: string | null;
  providers: Provider[];
  consents: { kind: ConsentKind; documentVersion: string; acceptedAt: string }[];
}
