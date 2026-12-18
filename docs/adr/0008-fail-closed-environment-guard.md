# 0008. A fail-closed environment guard, backed by a database trigger

Status: Accepted (2026-12-11, revised 2026-12-13)

## Context
The same image runs locally and in production. Locally, missing credentials fall back to simpler adapters (a mock model, a local key, a test sign-in, in-memory limits). `next build` always sets `NODE_ENV=production`, so the build can't tell the two apart, and a mistaken task definition must never ship a mock or a test sign-in to real users.

## Decision
- The composition root reads `HIDAMARI_ENV` at startup. **Only `local`, set by `docker-compose.yml`, allows fallbacks.** Missing or unknown values are treated as production, and the app refuses to start if any fallback is configured or a production value is missing.
- **A second, independent guard in the database:** a trigger rejects test-sign-in identities unless the database itself is marked `local` (set by the docker-compose database init, or by the integration tests on a throwaway CI database that opts in with `HIDAMARI_INTEGRATION_DB=1`). It's an unconditional migration, so it can't be skipped by a production-only migration step.

## Consequences
- A wrong environment variable fails loudly at startup instead of quietly weakening production.
- Local setup needs `pnpm setup:local` once (it writes local keys) and the docker-compose database init; CI's test setup marks its database itself.
- Both guards are covered by tests; the trigger was verified against a real Postgres during design review.

## Links
[05 §1, §5](../05-basic-design.md#1-this-repo-vs-production) · [06 §1](../06-detailed-design.md#1-database-schema-postgres-16-drizzle-migrations)
