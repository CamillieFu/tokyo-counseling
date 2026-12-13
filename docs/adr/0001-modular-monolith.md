# 0001. A modular monolith in one package

Status: Accepted (2026-12-13, after the fifth adversarial review)

## Context
Hidamari is one product with one request path, one database, and a "delete everything" that must run in one transaction across every user-owned table. It has about a dozen routes, one screen and a handful of scheduled jobs. The first proposal was a pnpm monorepo (two apps, four packages) with six DDD bounded contexts, each with its own `domain/`, `application/` and `ports/`. Review found that the contexts would call each other in cycles (spend ↔ conversation, memory ↔ identity), that several had no invariants of their own, and that the package split enforced nothing a lint rule couldn't.

## Decision
One package and one deployable, organised around where the rules actually are:
- `src/core`: pure TypeScript plus zod, no I/O. Domain modules: `safety` (a leaf), `conversation`, `memory`, `account`, the `spend` policy, and browser-safe `contracts`.
- `src/application`: one use-case layer that orchestrates core through ports.
- `src/ports` and `src/adapters`: hexagonal boundaries for every vendor (Anthropic, KMS, Postgres, Valkey, OAuth, push).
- `src/composition`: the only place adapters are wired.

Boundaries are enforced by ESLint import rules in a separate, visible `architecture` CI job.

## Consequences
- One `package.json`, one tsconfig, one Vitest config, one Docker image. Less to explain and maintain.
- Core is testable without Next.js, and jobs reuse the same use cases.
- Boundaries depend on the lint job rather than the package manager. The job is required in CI, so a violation still fails the build.
- If a second deployable ever appears, `src/core` can move into a package without changing its imports.

## Links
[05 §6](../05-basic-design.md#6-repository-layout-a-modular-monolith) · [Review log](../reviews/2026-12-13-repo-structure-review.md)
