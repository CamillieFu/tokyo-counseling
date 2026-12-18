CREATE TABLE "auth_identities" (
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_subject" text NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_identities_provider_provider_subject_pk" PRIMARY KEY("provider","provider_subject"),
	CONSTRAINT "auth_identities_provider" CHECK (provider IN ('line','apple','google','dev'))
);
--> statement-breakpoint
CREATE TABLE "consent_proofs" (
	"subject_hash" "bytea" NOT NULL,
	"kind" text NOT NULL,
	"document_version" text NOT NULL,
	"accepted_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consents" (
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"document_version" text NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consents_user_id_kind_document_version_pk" PRIMARY KEY("user_id","kind","document_version"),
	CONSTRAINT "consents_kind" CHECK (kind IN ('terms','privacy','sensitive_data','overseas_transfer'))
);
--> statement-breakpoint
CREATE TABLE "feedback_daily" (
	"day" date NOT NULL,
	"library_version" text NOT NULL,
	"mode" text NOT NULL,
	"rating" text NOT NULL,
	"ratings" integer NOT NULL,
	CONSTRAINT "feedback_daily_day_library_version_mode_rating_pk" PRIMARY KEY("day","library_version","mode","rating"),
	CONSTRAINT "feedback_daily_rating" CHECK (rating IN ('helpful','not_helpful'))
);
--> statement-breakpoint
CREATE TABLE "feedback_reasons_daily" (
	"day" date NOT NULL,
	"library_version" text NOT NULL,
	"mode" text NOT NULL,
	"rating" text NOT NULL,
	"reason" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "feedback_reasons_daily_day_library_version_mode_rating_reason_pk" PRIMARY KEY("day","library_version","mode","rating","reason")
);
--> statement-breakpoint
CREATE TABLE "memory_notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"text_ct" "bytea" NOT NULL,
	"kind" text NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"sensitivity" text NOT NULL,
	"source" text NOT NULL,
	"use_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "memory_notes_kind" CHECK (kind IN ('situation','feeling','person','strength','preference','avoid')),
	CONSTRAINT "memory_notes_sensitivity" CHECK (sensitivity IN ('normal','careful')),
	CONSTRAINT "memory_notes_source" CHECK (source IN ('proposed_by_hidamari','written_by_user')),
	CONSTRAINT "memory_notes_avoid_careful" CHECK ("memory_notes"."kind" <> 'avoid' OR "memory_notes"."sensitivity" = 'careful')
);
--> statement-breakpoint
CREATE TABLE "next_steps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"plan_ct" "bytea" NOT NULL,
	"check_in_at" timestamp with time zone,
	"check_in_channel" text NOT NULL,
	"check_in_notified_at" timestamp with time zone,
	"status" text NOT NULL,
	"reflection_ct" "bytea",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "next_steps_channel" CHECK (check_in_channel IN ('next_visit','push')),
	CONSTRAINT "next_steps_status" CHECK (status IN ('planned','done','partly','not_yet','let_go')),
	CONSTRAINT "next_steps_closed" CHECK (("next_steps"."status" = 'planned') = ("next_steps"."closed_at" IS NULL)),
	CONSTRAINT "next_steps_push_time" CHECK ("next_steps"."check_in_channel" <> 'push' OR "next_steps"."check_in_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id_hash" "bytea" PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"authenticated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "spend_slots" (
	"day" date NOT NULL,
	"slot" integer NOT NULL,
	"spent_usd" numeric(10, 4) DEFAULT '0' NOT NULL,
	"holder" text,
	"lease_until" timestamp with time zone,
	CONSTRAINT "spend_slots_day_slot_pk" PRIMARY KEY("day","slot"),
	CONSTRAINT "spend_slots_slot" CHECK ("spend_slots"."slot" >= 0)
);
--> statement-breakpoint
CREATE TABLE "usage_counters" (
	"day" date NOT NULL,
	"library_version" text NOT NULL,
	"metric" text NOT NULL,
	"count" bigint NOT NULL,
	CONSTRAINT "usage_counters_day_library_version_metric_pk" PRIMARY KEY("day","library_version","metric")
);
--> statement-breakpoint
CREATE TABLE "user_keys" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"wrapped_dek" "bytea" NOT NULL,
	"key_ref" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"nickname" text,
	"adult_confirmed_at" timestamp with time zone NOT NULL,
	"teen_detected_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_nickname_length" CHECK (char_length("users"."nickname") <= 30)
);
--> statement-breakpoint
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_notes" ADD CONSTRAINT "memory_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "next_steps" ADD CONSTRAINT "next_steps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_keys" ADD CONSTRAINT "user_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_identities_user_idx" ON "auth_identities" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "consent_proofs_subject_idx" ON "consent_proofs" USING btree ("subject_hash");--> statement-breakpoint
CREATE INDEX "memory_notes_user_idx" ON "memory_notes" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "next_steps_one_open_idx" ON "next_steps" USING btree ("user_id") WHERE "next_steps"."status" = 'planned';--> statement-breakpoint
CREATE INDEX "next_steps_due_idx" ON "next_steps" USING btree ("check_in_at") WHERE "next_steps"."status" = 'planned' AND "next_steps"."check_in_channel" = 'push' AND "next_steps"."check_in_notified_at" IS NULL;--> statement-breakpoint
CREATE INDEX "next_steps_closed_idx" ON "next_steps" USING btree ("closed_at") WHERE "next_steps"."closed_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_last_seen_idx" ON "sessions" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "sessions_created_idx" ON "sessions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "users_last_active_idx" ON "users" USING btree ("last_active_at");