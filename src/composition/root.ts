import "server-only";
import { randomUUID } from "node:crypto";
import { createHmacTokenSigner, parseSigningKeys } from "@/adapters/crypto/hmac-token-signer";
import { addressFromViewerHeader, createNetworkKeyer } from "@/adapters/crypto/network-key";
import { createMemoryRateLimitStore } from "@/adapters/memory/memory-rate-limit-store";
import { createMockChatModel } from "@/adapters/mock/mock-chat-model";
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
import { LIBRARY_VERSION } from "@/content/library-version";
import { SUPPORT_RESOURCES } from "@/content/support-resources";

// The only place adapters are chosen and wired (05 §6, ADR 0001). Phase 1 so far has only the local
// adapters, so a production process refuses to start here rather than run with mocks (ADR 0008).

export interface Root {
  sendMessage(input: Omit<SendMessageInput, "networkKey"> & { headers: Headers }): Promise<SendMessageResult>;
  /** Support for a request rejected before a turn could run (413, 500), from whatever body arrived. */
  supportForRejected(body: unknown, locale: "ja" | "en"): Support;
  /** Changes must come from Hidamari's own pages (03 §1). */
  isAllowedOrigin(origin: string | null, requestUrl: string): boolean;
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

function requireValue(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new ConfigurationError([`${name} is missing (locally, run \`pnpm setup:local\`)`]);
  return value;
}

export function buildRoot(env: Env): Root {
  const environment = resolveEnvironment(env.HIDAMARI_ENV);
  assertSafeForEnvironment(
    environment,
    {
      chatModel: "mock",
      classifier: "mock",
      keyProvider: "local",
      devSignIn: env.HIDAMARI_DEV_LOGIN === "1",
      rateLimitStore: "memory",
    },
    {
      kmsKeyId: Boolean(env.KMS_KEY_ID),
      databaseUrl: Boolean(env.DATABASE_URL),
      redisUrl: Boolean(env.REDIS_URL),
      publicOrigin: Boolean(env.PUBLIC_ORIGIN),
    },
  );

  // A trailing slash or a path would make every Origin check fail: refuse to start instead.
  if (env.PUBLIC_ORIGIN && new URL(env.PUBLIC_ORIGIN).origin !== env.PUBLIC_ORIGIN) {
    throw new ConfigurationError([
      `PUBLIC_ORIGIN must be an origin like https://example.jp, not ${env.PUBLIC_ORIGIN}`,
    ]);
  }

  const signer = createHmacTokenSigner(parseSigningKeys(requireValue(env, "TOKEN_SIGNING_KEYS")));
  const networkKey = createNetworkKeyer(Buffer.from(requireValue(env, "RATE_LIMIT_HASH_KEY"), "base64"));
  const deps = {
    chatModel: createMockChatModel(),
    classifier: createMockSafetyClassifier(),
    rateLimits: createMemoryRateLimitStore(),
    fallbackRateLimits: createMemoryRateLimitStore(),
    signer,
    supportResources: SUPPORT_RESOURCES,
    libraryVersion: LIBRARY_VERSION,
    now: () => Math.floor(Date.now() / 1000),
    newConversationId: randomUUID,
  };

  return {
    sendMessage: ({ headers, ...input }) => {
      const address = clientAddress(environment, headers);
      // An unidentifiable network skips the network limit (a misconfigured header must not put
      // everyone into one bucket); the per-conversation limit and the spend caps still apply.
      return sendMessage(deps, { ...input, networkKey: address === "unknown" ? null : networkKey(address) });
    },
    supportForRejected: (body, locale) => supportForRejectedRequest(deps, body, locale),
    isAllowedOrigin: (origin, requestUrl) =>
      origin !== null && origin === (env.PUBLIC_ORIGIN || new URL(requestUrl).origin),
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
