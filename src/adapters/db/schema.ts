import { sql } from "drizzle-orm";
import { CONSENT_KINDS, PROVIDERS } from "@/core/contracts/account";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// The database schema (06 §1). Every child of `users` cascades on delete, so "delete everything" is one
// DELETE (after the ConsentProofs are written, in the same transaction). Ciphertext is bytea.

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
const at = (name: string) => timestamp(name, { withTimezone: true });
const now = (name: string) => at(name).notNull().defaultNow();
const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });
const oneOf = (column: string, values: readonly string[]) =>
  sql.raw(`${column} IN (${values.map((value) => `'${value}'`).join(",")})`);

export const NOTE_KINDS = ["situation", "feeling", "person", "strength", "preference", "avoid"] as const;
export const STEP_STATUSES = ["planned", "done", "partly", "not_yet", "let_go"] as const;

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    nickname: text("nickname"),
    adultConfirmedAt: at("adult_confirmed_at").notNull(),
    // Set on teen detection; cleared only by re-confirming 18+ (05 §12).
    teenDetectedAt: at("teen_detected_at"),
    createdAt: now("created_at"),
    lastActiveAt: now("last_active_at"),
  },
  (t) => [
    check("users_nickname_length", sql`char_length(${t.nickname}) <= 30`),
    index("users_last_active_idx").on(t.lastActiveAt),
  ],
);

export const userKeys = pgTable("user_keys", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  wrappedDek: bytea("wrapped_dek").notNull(),
  // The KMS key ARN, or "local:v1".
  keyRef: text("key_ref").notNull(),
  createdAt: now("created_at"),
});

export const authIdentities = pgTable(
  "auth_identities",
  {
    userId: userId(),
    provider: text("provider", { enum: PROVIDERS }).notNull(),
    providerSubject: text("provider_subject").notNull(),
    linkedAt: now("linked_at"),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerSubject] }),
    check("auth_identities_provider", oneOf("provider", PROVIDERS)),
    index("auth_identities_user_idx").on(t.userId),
  ],
);

export const consents = pgTable(
  "consents",
  {
    userId: userId(),
    kind: text("kind", { enum: CONSENT_KINDS }).notNull(),
    documentVersion: text("document_version").notNull(),
    // The language the documents were shown in, as evidence of what was agreed to.
    locale: text("locale", { enum: ["ja", "en"] }).notNull(),
    acceptedAt: now("accepted_at"),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.kind, t.documentVersion] }),
    check("consents_kind", oneOf("kind", CONSENT_KINDS)),
    check("consents_locale", oneOf("locale", ["ja", "en"])),
  ],
);

/** Proof that consent was given, kept after deletion with no link to the user (02 E1). */
export const consentProofs = pgTable(
  "consent_proofs",
  {
    // HMAC-SHA256(SUBJECT_HASH_KEY, provider || ':' || subject), and which key made it (for rotation).
    subjectHash: bytea("subject_hash").notNull(),
    subjectKey: text("subject_key").notNull(),
    kind: text("kind").notNull(),
    documentVersion: text("document_version").notNull(),
    locale: text("locale").notNull(),
    acceptedAt: at("accepted_at").notNull(),
    // The 18+ confirmation outlives the account too.
    adultConfirmedAt: at("adult_confirmed_at").notNull(),
    deletedAt: now("deleted_at"),
  },
  (t) => [index("consent_proofs_subject_idx").on(t.subjectHash)],
);

export const memoryNotes = pgTable(
  "memory_notes",
  {
    id: uuid("id").primaryKey(),
    userId: userId(),
    textCt: bytea("text_ct").notNull(),
    kind: text("kind", { enum: NOTE_KINDS }).notNull(),
    pinned: boolean("pinned").notNull().default(false),
    sensitivity: text("sensitivity", { enum: ["normal", "careful"] }).notNull(),
    source: text("source", { enum: ["proposed_by_hidamari", "written_by_user"] }).notNull(),
    useCount: integer("use_count").notNull().default(0),
    createdAt: now("created_at"),
    updatedAt: now("updated_at"),
    lastUsedAt: at("last_used_at"),
  },
  (t) => [
    check("memory_notes_kind", oneOf("kind", NOTE_KINDS)),
    check("memory_notes_sensitivity", oneOf("sensitivity", ["normal", "careful"])),
    check("memory_notes_source", oneOf("source", ["proposed_by_hidamari", "written_by_user"])),
    // `avoid` is always careful, in the database too (A13).
    check("memory_notes_avoid_careful", sql`${t.kind} <> 'avoid' OR ${t.sensitivity} = 'careful'`),
    index("memory_notes_user_idx").on(t.userId),
  ],
);

export const nextSteps = pgTable(
  "next_steps",
  {
    id: uuid("id").primaryKey(),
    userId: userId(),
    planCt: bytea("plan_ct").notNull(),
    checkInAt: at("check_in_at"),
    checkInChannel: text("check_in_channel", { enum: ["next_visit", "push"] }).notNull(),
    // Set in the same transaction as the push; cleared when check_in_at changes.
    checkInNotifiedAt: at("check_in_notified_at"),
    status: text("status", { enum: STEP_STATUSES }).notNull(),
    reflectionCt: bytea("reflection_ct"),
    createdAt: now("created_at"),
    closedAt: at("closed_at"),
  },
  (t) => [
    check("next_steps_channel", oneOf("check_in_channel", ["next_visit", "push"])),
    check("next_steps_status", oneOf("status", STEP_STATUSES)),
    check("next_steps_closed", sql`(${t.status} = 'planned') = (${t.closedAt} IS NULL)`),
    check("next_steps_push_time", sql`${t.checkInChannel} <> 'push' OR ${t.checkInAt} IS NOT NULL`),
    // One open step at a time.
    uniqueIndex("next_steps_one_open_idx")
      .on(t.userId)
      .where(sql`${t.status} = 'planned'`),
    // Each reminder is sent once.
    index("next_steps_due_idx")
      .on(t.checkInAt)
      .where(
        sql`${t.status} = 'planned' AND ${t.checkInChannel} = 'push' AND ${t.checkInNotifiedAt} IS NULL`,
      ),
    // The 90-day purge.
    index("next_steps_closed_idx")
      .on(t.closedAt)
      .where(sql`${t.closedAt} IS NOT NULL`),
  ],
);

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey(),
  userId: userId(),
  // Upserted on endpoint: a shared phone moves to the newly signed-in account.
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: now("created_at"),
});

export const sessions = pgTable(
  "sessions",
  {
    // SHA-256 of the cookie value; the value itself is never stored.
    idHash: bytea("id_hash").primaryKey(),
    userId: userId(),
    createdAt: now("created_at"),
    lastSeenAt: now("last_seen_at"),
    // "Recent sign-in" for 覚えていること (24 h).
    authenticatedAt: now("authenticated_at"),
  },
  (t) => [
    index("sessions_user_idx").on(t.userId),
    index("sessions_last_seen_idx").on(t.lastSeenAt),
    index("sessions_created_idx").on(t.createdAt),
  ],
);

/** Aggregates only: nothing links a rating to a person (02 §D). */
export const feedbackDaily = pgTable(
  "feedback_daily",
  {
    day: date("day").notNull(),
    libraryVersion: text("library_version").notNull(),
    mode: text("mode").notNull(),
    rating: text("rating", { enum: ["helpful", "not_helpful"] }).notNull(),
    ratings: integer("ratings").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.libraryVersion, t.mode, t.rating] }),
    check("feedback_daily_rating", oneOf("rating", ["helpful", "not_helpful"])),
  ],
);

export const feedbackReasonsDaily = pgTable(
  "feedback_reasons_daily",
  {
    day: date("day").notNull(),
    libraryVersion: text("library_version").notNull(),
    mode: text("mode").notNull(),
    rating: text("rating").notNull(),
    reason: text("reason").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.libraryVersion, t.mode, t.rating, t.reason] })],
);

/** The fleet-wide daily spend bound (06 §8): T slots a day, each worth D, leased by tasks. */
export const spendSlots = pgTable(
  "spend_slots",
  {
    day: date("day").notNull(),
    slot: integer("slot").notNull(),
    spentUsd: numeric("spent_usd", { precision: 10, scale: 4 }).notNull().default("0"),
    holder: text("holder"),
    leaseUntil: at("lease_until"),
  },
  (t) => [primaryKey({ columns: [t.day, t.slot] }), check("spend_slots_slot", sql`${t.slot} >= 0`)],
);

export const usageCounters = pgTable(
  "usage_counters",
  {
    day: date("day").notNull(),
    libraryVersion: text("library_version").notNull(),
    metric: text("metric").notNull(),
    count: bigint("count", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.libraryVersion, t.metric] })],
);
