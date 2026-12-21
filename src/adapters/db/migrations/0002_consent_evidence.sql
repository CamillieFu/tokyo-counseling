-- Consent evidence (APPI): the language shown, and what the proof outlives the account with.
-- NOT NULL without defaults is safe: nothing wrote to these tables before this migration.
ALTER TABLE "consent_proofs" ADD COLUMN "subject_key" text NOT NULL;--> statement-breakpoint
ALTER TABLE "consent_proofs" ADD COLUMN "locale" text NOT NULL;--> statement-breakpoint
ALTER TABLE "consent_proofs" ADD COLUMN "adult_confirmed_at" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "consents" ADD COLUMN "locale" text NOT NULL;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_locale" CHECK (locale IN ('ja','en'));