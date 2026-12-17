import { ConfigurationError, resolveEnvironment } from "@/config/environment";

/**
 * Production builds the composition root as the process starts (from `instrumentation.ts`) and exits
 * if the environment guard refuses it (ADR 0008). A refused task then never registers with the load
 * balancer; if every task is refused, the load balancer answers 503 and CloudFront serves the static
 * support page (05 §2), instead of the load balancer failing open to tasks that answer 500.
 * Locally nothing happens here: the root is built on the first request, as before.
 */
export function checkAtBoot(deps: {
  env: Readonly<Record<string, string | undefined>>;
  buildRoot: () => unknown;
  exit: (code: number) => void;
  log: (line: string) => void;
}): void {
  if (resolveEnvironment(deps.env.HIDAMARI_ENV) === "local") return;
  try {
    deps.buildRoot();
  } catch (error) {
    // The guard's message lists which settings are wrong, never their values.
    deps.log(error instanceof ConfigurationError ? error.message : "The app could not start.");
    deps.exit(1);
  }
}
