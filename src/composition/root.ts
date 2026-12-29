import "server-only";
import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { createAnthropicChatModel } from "@/adapters/anthropic/chat-model";
import { ANTHROPIC_BASE_URL, anthropicCalls } from "@/adapters/anthropic/client";
import { createGatedAnthropic } from "@/adapters/anthropic/gated";
import { createAnthropicSafetyClassifier } from "@/adapters/anthropic/safety-classifier";
import {
  createHmacTokenSigner,
  parseSigningKeys,
  type SigningKeys,
} from "@/adapters/crypto/hmac-token-signer";
import { addressFromViewerHeader, createNetworkKeyer } from "@/adapters/crypto/network-key";
import { createMemoryRateLimitStore } from "@/adapters/memory/memory-rate-limit-store";
import { connectValkey } from "@/adapters/valkey/client";
import { createValkeyRateLimitStore } from "@/adapters/valkey/valkey-rate-limit-store";
import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";
import { createStdoutMetrics } from "@/adapters/observability/stdout-metrics";
import {
  BUDGET_PREVIEWS,
  parseBudgetPreview,
  SPENT,
  withBudgetPreview,
} from "@/adapters/mock/budget-preview";
import { createKmsKeyProvider } from "@/adapters/aws/kms-key-provider";
import { createPolledRuntimeFlags, ssmReader } from "@/adapters/aws/ssm-runtime-flags";
import { createEnvRuntimeFlags } from "@/adapters/memory/env-runtime-flags";
import { hashSessionToken, newSessionToken, uuidv7 } from "@/adapters/crypto/ids";
import { createFieldCipher } from "@/adapters/crypto/field-cipher";
import { createLocalKeyProvider } from "@/adapters/crypto/local-key-provider";
import { createSealer } from "@/adapters/crypto/sealed";
import { createSubjectHasher } from "@/adapters/crypto/subject-hash";
import { createPostgresAccountStore } from "@/adapters/db/postgres-account-store";
import { createPostgresUserKeyStore } from "@/adapters/db/postgres-user-key-store";
import {
  createAccount,
  deleteEverything,
  getAccount,
  renameAccount,
  signIn,
  signOut,
  type AccountDeps,
  type CreateAccountResult,
  type DeleteResult,
  type SignInResult,
} from "@/application/accounts";
import { PROVIDERS, type AccountView, type CreateAccountRequest } from "@/core/contracts/account";
import type { Identity } from "@/ports/account-store";
import type { FieldCipher } from "@/ports/field-cipher";
import { z } from "zod";
import { connectDatabase, type Database } from "@/adapters/db/client";
import { createLeasedSpendLedger, TICK_MS, type LeasedSpendLedger } from "@/adapters/db/leased-spend-ledger";
import { pausedWhenNoSlot } from "@/composition/no-slot";
import { createPostgresSlotStore } from "@/adapters/db/postgres-slot-store";
import { createMockChatModel } from "@/adapters/mock/mock-chat-model";
import { createMockWrapUpModel } from "@/adapters/mock/mock-wrap-up-model";
import { createAnthropicWrapUpModel } from "@/adapters/anthropic/wrap-up-model";
import { wrapUp, type WrapUpInput, type WrapUpResult } from "@/application/wrap-up";
import { createMockSafetyClassifier } from "@/adapters/mock/mock-safety-classifier";
import {
  sendMessage,
  supportForRejectedRequest,
  type SendMessageInput,
  type SendMessageResult,
  type Support,
} from "@/application/send-message";
import {
  assertSafeForEnvironment,
  ConfigurationError,
  resolveEnvironment,
  type HidamariEnv,
} from "@/config/environment";
import { DEFAULT_CHAT_MODEL, DEFAULT_CLASSIFIER_MODEL } from "@/composition/models";
import { LIBRARY_VERSION } from "@/content/library-version";
import type { Metrics } from "@/ports/metrics";
import { dailyBudgetUsd } from "@/core/spend/budget";
import { SUPPORT_RESOURCES } from "@/content/support-resources";

// The only place adapters are chosen and wired (05 §6, ADR 0001). Claude is used when a key is set;
// otherwise the scripted mocks, which a production process refuses to start with (ADR 0008).

export interface Root {
  sendMessage(input: Omit<SendMessageInput, "networkKey"> & { headers: Headers }): Promise<SendMessageResult>;
  /** The teen's きもちメモ at the end of a conversation (FR13.6); nothing is saved. */
  wrapUp(input: Omit<WrapUpInput, "networkKey"> & { headers: Headers }): Promise<WrapUpResult>;
  /** Support for a request rejected before a turn could run (413, 500), from whatever body arrived. */
  supportForRejected(body: unknown, locale: "ja" | "en"): Support;
  /** Changes must come from Hidamari's own pages (03 §1). */
  isAllowedOrigin(origin: string | null, requestUrl: string): boolean;
  /** The kill switch (03 §11), or no spend slot free (06 §8): the pages show only the contacts. */
  killSwitchOn(): boolean;
  /** On SIGTERM: saves the day's spend and gives the slot back. */
  shutdown(): Promise<void>;
  /** Sign-in and the account (03 §5); null without a database. */
  accounts: AccountsRoot | null;
}

export interface AccountsRoot {
  /** The test sign-in: a local run with HIDAMARI_DEV_LOGIN=1 only (05 §7). */
  devSignIn: boolean;
  /** Cookies are Secure everywhere but a local run (which is plain http). */
  secureCookies: boolean;
  /** `currentSession` is this browser's session, if any: replaced, never kept alongside (05 §7). */
  signIn(identity: Identity, currentSession: string | undefined): Promise<SignInResult>;
  createAccount(
    pendingSignUp: string | undefined,
    request: CreateAccountRequest,
    currentSession: string | undefined,
  ): Promise<CreateAccountResult>;
  getAccount(sessionToken: string | undefined): Promise<AccountView | null>;
  rename(sessionToken: string | undefined, nickname: string | null): Promise<boolean>;
  deleteEverything(sessionToken: string | undefined): Promise<DeleteResult>;
  signOut(sessionToken: string | undefined, options: { everywhere: boolean }): Promise<void>;
}

/** The accounts feature over Postgres; SUBJECT_HASH_KEY keys the consent proofs. Failures are counted. */
function accountsOver(
  db: Database,
  env: Env,
  signingKeys: SigningKeys,
  local: boolean,
  metrics: Metrics,
  cipher: FieldCipher,
): AccountsRoot {
  const deps: AccountDeps = {
    store: createPostgresAccountStore(db),
    pendingSignUp: createSealer(signingKeys, "pending-sign-up", identitySchema),
    proofSubject: createSubjectHasher(Buffer.from(requireValue(env, "SUBJECT_HASH_KEY"), "base64")),
    newSessionToken,
    hashSessionToken,
    newUserId: () => uuidv7(),
    now: () => new Date(),
    forgetDataKey: (userId) => cipher.forget(userId),
  };
  const counted =
    <A extends unknown[], R>(action: string, run: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      try {
        return await run(...args);
      } catch (error) {
        metrics.count("account_failure", { action });
        throw error;
      }
    };
  return {
    devSignIn: local && env.HIDAMARI_DEV_LOGIN === "1",
    secureCookies: !local,
    signIn: counted("sign_in", (identity, current) => signIn(deps, identity, current)),
    createAccount: counted("create", (pending, request, current) =>
      createAccount(deps, pending, request, current),
    ),
    getAccount: counted("get", (token) => getAccount(deps, token)),
    rename: counted("rename", (token, nickname) => renameAccount(deps, token, nickname)),
    deleteEverything: counted("delete", (token) => deleteEverything(deps, token)),
    signOut: counted("sign_out", (token, options) => signOut(deps, token, options)),
  };
}

const identitySchema = z
  .object({ provider: z.enum(PROVIDERS), subject: z.string().min(1).max(255) })
  .strict();

/** The daily spend slot (06 §8), leased now and looked after every TICK_MS for this process's life. */
function startLeasedLedger(db: Database, slots: number, metrics: Metrics): LeasedSpendLedger {
  const ledger = createLeasedSpendLedger({
    store: createPostgresSlotStore(db),
    slots,
    holder: randomUUID(),
    onError: () => metrics.count("spend_ledger_failure", {}),
  });
  void ledger.tick();
  setInterval(() => void ledger.tick(), TICK_MS).unref();
  return ledger;
}

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Production trusts only CloudFront's viewer address (the ALB accepts only CloudFront, 05 §2), never
 * X-Forwarded-For, which any client can set. Locally everyone is one network.
 */
export function clientAddress(environment: HidamariEnv, headers: Headers): string {
  return environment === "production"
    ? addressFromViewerHeader(headers.get("cloudfront-viewer-address") ?? "")
    : "127.0.0.1";
}

/** A positive number from config, or the default; anything else stops startup with a clear message. */
function positiveNumber(env: Env, name: string, fallback: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0)
    throw new ConfigurationError([`${name} must be a positive number`]);
  return value;
}

/**
 * A whole number of at least `min` from config, or the default. The gate keeps 10% of these limits for
 * crisis conversations, so a value below the minimum would refuse everyone else's calls.
 */
function wholeNumber(env: Env, name: string, fallback: number, min: number): number {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min)
    throw new ConfigurationError([`${name} must be a whole number of at least ${min}`]);
  return value;
}

/** A turn runs a classifier call and a reply at once (retries count only per minute): two slots, plus the crisis share. */
export const MIN_CONCURRENT = 3;
/** The 10% kept for crisis must fit a reply and its one retry: 2 of 20. */
export const MIN_ATTEMPTS_PER_MIN = 20;

function requireValue(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new ConfigurationError([`${name} is missing (locally, run \`pnpm setup:local\`)`]);
  return value;
}

/** Per-user envelope encryption (06 §2): KMS whenever KMS_KEY_ID is set (always in production). */
function fieldCipherOver(db: Database, env: Env): FieldCipher {
  const provider = env.KMS_KEY_ID
    ? createKmsKeyProvider(env.KMS_KEY_ID)
    : createLocalKeyProvider(Buffer.from(requireValue(env, "LOCAL_DATA_KEY"), "base64"));
  return createFieldCipher({ keys: createPostgresUserKeyStore(db), provider });
}

export function buildRoot(env: Env): Root {
  const environment = resolveEnvironment(env.HIDAMARI_ENV);
  const preview = parseBudgetPreview(env.HIDAMARI_BUDGET_PREVIEW);
  if (env.HIDAMARI_BUDGET_PREVIEW && !preview)
    throw new ConfigurationError([`HIDAMARI_BUDGET_PREVIEW must be one of: ${BUDGET_PREVIEWS.join(", ")}`]);
  // Real Claude only with a key; without one (the usual local run) the scripted mocks stand in.
  const claude = env.ANTHROPIC_API_KEY
    ? anthropicCalls(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: ANTHROPIC_BASE_URL }))
    : null;
  const metrics = createStdoutMetrics();
  // The spending ceiling (06 §8) on every Claude call: D = 1.5 × B / 30 / T. The local default
  // (B = $10, T = 1) caps a real key at about $0.50 a day.
  const maxTasks = wholeNumber(env, "ANTHROPIC_MAX_TASKS", 1, 1);
  // Leased from Postgres whenever there is one (always in production), so restarts can't reset the
  // day; this process's memory otherwise, which the guard refuses in production.
  // One pool for everything that needs Postgres (the spend ledger, accounts).
  const database = env.DATABASE_URL ? connectDatabase(env.DATABASE_URL).db : null;
  const leased = claude && database ? startLeasedLedger(database, maxTasks, metrics) : null;
  const ledger = leased ?? createMemorySpendLedger();
  const gate = claude
    ? createGatedAnthropic(
        claude,
        {
          dailyBudgetUsd: dailyBudgetUsd(positiveNumber(env, "ANTHROPIC_MONTHLY_BUDGET_USD", 10), maxTasks),
          attemptsPerMinute: wholeNumber(env, "ANTHROPIC_ATTEMPTS_PER_MIN", 120, MIN_ATTEMPTS_PER_MIN),
          maxConcurrent: wholeNumber(env, "ANTHROPIC_MAX_CONCURRENT", 50, MIN_CONCURRENT),
        },
        ledger,
      )
    : null;
  assertSafeForEnvironment(
    environment,
    {
      chatModel: claude ? "anthropic" : "mock",
      classifier: claude ? "anthropic" : "mock",
      keyProvider: env.KMS_KEY_ID ? "kms" : "local",
      localDataKey: Boolean(env.LOCAL_DATA_KEY),
      devSignIn: env.HIDAMARI_DEV_LOGIN === "1",
      budgetPreview: preview !== null,
      rateLimitStore: env.REDIS_URL ? "valkey" : "memory",
      spendLedger: leased ? "postgres" : "memory",
    },
    {
      kmsKeyId: Boolean(env.KMS_KEY_ID),
      databaseUrl: Boolean(env.DATABASE_URL),
      redisUrl: Boolean(env.REDIS_URL),
      redisTls: /^(rediss|valkeys):\/\//.test(env.REDIS_URL ?? ""),
      publicOrigin: Boolean(env.PUBLIC_ORIGIN),
      killSwitchParameter: Boolean(env.KILL_SWITCH_PARAMETER),
    },
  );

  // A trailing slash or a path would make every Origin check fail: refuse to start instead.
  if (env.PUBLIC_ORIGIN && new URL(env.PUBLIC_ORIGIN).origin !== env.PUBLIC_ORIGIN) {
    throw new ConfigurationError([
      `PUBLIC_ORIGIN must be an origin like https://example.jp, not ${env.PUBLIC_ORIGIN}`,
    ]);
  }

  // One per process, so "delete everything" evicts the only cached copy of a user's key.
  const cipher = database ? fieldCipherOver(database, env) : null;
  const signingKeys = parseSigningKeys(requireValue(env, "TOKEN_SIGNING_KEYS"));
  const signer = createHmacTokenSigner(signingKeys);
  const networkKey = createNetworkKeyer(Buffer.from(requireValue(env, "RATE_LIMIT_HASH_KEY"), "base64"));
  const killSwitch = env.KILL_SWITCH_PARAMETER
    ? createPolledRuntimeFlags(ssmReader(env.KILL_SWITCH_PARAMETER), () =>
        metrics.count("runtime_flags_read_failed", {}),
      )
    : createEnvRuntimeFlags(env.KILL_SWITCH);
  const chatModel = gate
    ? createAnthropicChatModel({ calls: gate, model: env.CHAT_MODEL || DEFAULT_CHAT_MODEL, metrics })
    : createMockChatModel();
  const deps = {
    chatModel: preview ? withBudgetPreview(chatModel, preview) : chatModel,
    wrapUpModel: gate
      ? createAnthropicWrapUpModel({ calls: gate, model: env.CHAT_MODEL || DEFAULT_CHAT_MODEL, metrics })
      : createMockWrapUpModel(),
    classifier: gate
      ? createAnthropicSafetyClassifier({
          calls: gate,
          model: env.CLASSIFIER_MODEL || DEFAULT_CLASSIFIER_MODEL,
          metrics,
        })
      : createMockSafetyClassifier(),
    // Shared counters in Valkey when it's configured (always in production); this process's memory
    // otherwise. Either way, the halved in-memory fallback covers an outage (03 §11).
    rateLimits: env.REDIS_URL
      ? createValkeyRateLimitStore({ script: connectValkey(env.REDIS_URL).rateLimitScript, metrics })
      : createMemoryRateLimitStore(),
    fallbackRateLimits: createMemoryRateLimitStore(),
    // The mocks cost nothing, so without a key nothing is ever slowed down.
    spend: preview ? SPENT : (gate ?? { shareUsedToday: () => 0 }),
    metrics,
    flags: pausedWhenNoSlot(killSwitch, ledger),
    signer,
    supportResources: SUPPORT_RESOURCES,
    libraryVersion: LIBRARY_VERSION,
    now: () => Math.floor(Date.now() / 1000),
    newConversationId: randomUUID,
  };

  /**
   * The hashed network key, or null when the address can't be identified: that skips the network rate
   * limit and slows down per conversation, so a misconfigured header can't stop everyone; it shares one
   * bucket only for the reserve's network caps. Counted, because in production the header is missing.
   */
  const networkOf = (headers: Headers): string | null => {
    const address = clientAddress(environment, headers);
    if (address !== "unknown") return networkKey(address);
    metrics.count("network_unknown", {});
    return null;
  };

  return {
    sendMessage: ({ headers, ...input }) => sendMessage(deps, { ...input, networkKey: networkOf(headers) }),
    wrapUp: ({ headers, ...input }) => wrapUp(deps, { ...input, networkKey: networkOf(headers) }),
    supportForRejected: (body, locale) => supportForRejectedRequest(deps, body, locale),
    isAllowedOrigin: (origin, requestUrl) =>
      origin !== null && origin === (env.PUBLIC_ORIGIN || new URL(requestUrl).origin),
    killSwitchOn: () => deps.flags.killSwitchOn(),
    shutdown: async () => {
      await leased?.stop();
    },
    accounts:
      database && cipher
        ? accountsOver(database, env, signingKeys, environment === "local", metrics, cipher)
        : null,
  };
}

const ROOT = Symbol.for("hidamari.root");
type WithRoot = typeof globalThis & { [ROOT]?: Root };

/** Built once per process and kept on globalThis, so dev hot reloads and repeated imports share it. */
export function getRoot(): Root {
  const store = globalThis as WithRoot;
  store[ROOT] ??= buildRoot(process.env);
  return store[ROOT];
}
