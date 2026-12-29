/** Where the process runs. Only an explicit `local` allows fallback adapters (ADR 0008). */
export type HidamariEnv = "local" | "production";

/** Which adapter the composition root has chosen for each fallback-capable port. */
export interface AdapterSelection {
  chatModel: "anthropic" | "mock";
  classifier: "anthropic" | "mock";
  keyProvider: "kms" | "local";
  /** LOCAL_DATA_KEY is set: ignored beside KMS, but a local secret has no place in production. */
  localDataKey: boolean;
  devSignIn: boolean;
  /** HIDAMARI_BUDGET_PREVIEW: pretends the budget is spent, to see the resting screens. */
  budgetPreview: boolean;
  rateLimitStore: "valkey" | "memory";
  /** Where today's AI spend is counted (06 §8): memory resets on restart, so production needs Postgres. */
  spendLedger: "postgres" | "memory";
}

/** Whether each production-only setting is present (values themselves never reach this module). */
export interface RequiredValues {
  kmsKeyId: boolean;
  databaseUrl: boolean;
  redisUrl: boolean;
  /** `REDIS_URL` uses TLS (`rediss://` or `valkeys://`): rate-limit keys and counts never cross the network in clear. */
  redisTls: boolean;
  /** The site's public origin, for the Origin check; behind CloudFront the request URL isn't it. */
  publicOrigin: boolean;
  /** The SSM parameter holding the kill switch: production must be able to switch itself off. */
  killSwitchParameter: boolean;
}

export class ConfigurationError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Refusing to start in production:\n- ${problems.join("\n- ")}`);
    this.name = "ConfigurationError";
  }
}

/** Fails closed: anything other than exactly "local", including a missing value, is production. */
export function resolveEnvironment(value: string | undefined): HidamariEnv {
  return value === "local" ? "local" : "production";
}

/**
 * Throws a ConfigurationError listing every problem when a production process is configured
 * with a local fallback or is missing a production value. Local processes are never blocked.
 */
export function assertSafeForEnvironment(
  env: HidamariEnv,
  adapters: AdapterSelection,
  required: RequiredValues,
): void {
  if (env === "local") return;

  const problems: string[] = [];
  if (adapters.chatModel === "mock") problems.push("the mock chat model is configured");
  if (adapters.classifier === "mock") problems.push("the mock safety classifier is configured");
  if (adapters.keyProvider === "local") problems.push("the local key provider is configured");
  if (adapters.localDataKey) problems.push("LOCAL_DATA_KEY is set");
  if (adapters.devSignIn) problems.push("the test sign-in is enabled (HIDAMARI_DEV_LOGIN)");
  if (adapters.budgetPreview) problems.push("the budget preview is enabled (HIDAMARI_BUDGET_PREVIEW)");
  if (adapters.rateLimitStore === "memory") problems.push("rate limits would be counted in memory");
  if (adapters.spendLedger === "memory")
    problems.push("AI spend would be counted in memory (resets on restart)");
  if (!required.kmsKeyId) problems.push("KMS_KEY_ID is missing");
  if (!required.databaseUrl) problems.push("DATABASE_URL is missing");
  if (!required.redisUrl) problems.push("REDIS_URL is missing");
  else if (!required.redisTls) problems.push("REDIS_URL must use TLS (rediss://)");
  if (!required.publicOrigin) problems.push("PUBLIC_ORIGIN is missing");
  if (!required.killSwitchParameter) problems.push("KILL_SWITCH_PARAMETER is missing");

  if (problems.length > 0) throw new ConfigurationError(problems);
}
