import { z } from "zod";

// The account API's shapes (03 §5), shared by the routes and the screens.

export const PROVIDERS = ["line", "apple", "google", "dev"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const CONSENT_KINDS = ["terms", "privacy", "sensitive_data", "overseas_transfer"] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

/** Each document's current version; a new one means asking again before the account is used. */
export const CONSENT_DOCUMENT_VERSIONS: Readonly<Record<ConsentKind, string>> = {
  terms: "2026-12",
  privacy: "2026-12",
  sensitive_data: "2026-12",
  overseas_transfer: "2026-12",
};

export const NICKNAME_MAX = 30;
const nickname = z
  .string()
  .trim()
  .max(NICKNAME_MAX)
  // No control, zero-width or direction-override characters: a name is shown back, never parsed.
  .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value), { message: "invisible characters aren't allowed" })
  .transform((value) => (value === "" ? null : value));

/**
 * All four consents, each to its current document, 18+ confirmed, and the language the documents were
 * shown in, all recorded as evidence (FR11.4, APPI; legal L1 and L5).
 */
export const createAccountRequestSchema = z
  .object({
    adultConfirmed: z.literal(true),
    locale: z.enum(["ja", "en"]),
    consents: z
      .array(z.object({ kind: z.enum(CONSENT_KINDS), documentVersion: z.string().max(20) }).strict())
      .refine(
        (consents) =>
          CONSENT_KINDS.every((kind) =>
            consents.some(
              (consent) =>
                consent.kind === kind && consent.documentVersion === CONSENT_DOCUMENT_VERSIONS[kind],
            ),
          ),
        { message: "every consent, to its current document, is required" },
      ),
    nickname: nickname.optional(),
  })
  .strict();
export type CreateAccountRequest = z.infer<typeof createAccountRequestSchema>;

export const renameRequestSchema = z.object({ nickname }).strict();

/** A stray request can't delete an account (FR11.6). */
export const deleteAccountRequestSchema = z.object({ confirm: z.literal(true) }).strict();

/** Sign out here, or everywhere (every session of this account, e.g. a phone someone else has). */
export const signOutRequestSchema = z.object({ everywhere: z.boolean().optional() }).strict();

/** `GET /api/account`; the screens parse it with this too, so a changed shape fails loudly, not oddly. */
export const accountViewSchema = z.object({
  nickname: z.string().nullable(),
  providers: z.array(z.enum(PROVIDERS)),
  consents: z.array(
    z.object({
      kind: z.enum(CONSENT_KINDS),
      documentVersion: z.string(),
      locale: z.enum(["ja", "en"]),
      acceptedAt: z.string(),
    }),
  ),
  /** With no email to warn anyone, the account shows when a year without use would delete it (D3). */
  keptUntil: z.string(),
});
export type AccountView = z.infer<typeof accountViewSchema>;

/** What the chat page offers: which sign-in methods exist here (none yet means no sign-in entry). */
export interface AccountsOffer {
  signInMethods: Provider[];
}

/** Where each sign-in method starts (03 §5); the test sign-in exists only in a local run. */
export const signInPath = (provider: Provider) => `/api/auth/${provider}/start`;
