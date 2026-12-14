# Repository structure review, 13 Dec 2026 (fifth adversarial pass)

Scope: the proposed repository structure (replacing 05 §6), checked against 01–06. Reviewer: an independent agent given the plan, the docs and the owner's constraints, plus a portfolio lens added by the owner: would the structure read as solid, current system design to a senior engineer on GitHub? The owner's ruling: **apply all**.

**Verdict:** the direction held (one deployable, ports and adapters, a fail-closed composition root, feature folders for the UI), but the packaging was over-built. A multi-package monorepo with six DDD bounded contexts created dependency cycles and read as "DDD vocabulary over a modular monolith". Replaced with a modular monolith in one package ([ADR 0001](../adr/0001-modular-monolith.md)).

| # | Severity | Finding | Ruling | Fixed in |
|---|---|---|---|---|
| 1 | Major | Monorepo and six contexts cost ~7 config surfaces and enforced nothing a lint rule couldn't | Accepted: one package, ESLint boundary rules in a visible CI job | 05 §6, §11, B3; ADR 0001 |
| 2 | Major | Per-context use-case layers created cycles (spend ↔ conversation, memory ↔ identity) | Accepted: safety as a pure leaf; one shared `application` layer; spend policy takes plain values | 05 §6 |
| 3 | Major | The Anthropic gate is infrastructure; "learning" isn't a context | Accepted: `GatedAnthropic` decorator in adapters, `SpendLedger` port, pure spend policy in core; counters become a `Metrics` adapter | 05 §5; 06 §8 |
| 4 | Major | "Core has no dependencies" contradicted zod and put crypto where the browser could import it | Accepted: core may import zod only; browser-safe `contracts`; `TokenSigner` and `FieldCipher` ports | 05 §5, §6 |
| 5 | Major | `server-only` in shared code would crash jobs and tests | Accepted: only in Next.js server modules; aliased in Vitest | 05 §6, §7 |
| 6 | Major | Module-level singletons would double caps and leak spend-slot leases | Accepted: root memoised on `globalThis`, started from `instrumentation.ts`, `SIGTERM` checkpoint | 05 §6; 06 §8, C13 |
| 7 | Major | Next's standalone output wouldn't contain the jobs | Accepted: esbuild-bundled `jobs/run.mjs`, run by `CMD` override; image smoke test | 05 §3, §6, §11; 06 §1 |
| 8 | Major | No production migration path; `drizzle-kit push` would skip the trigger | Accepted: `migrate` job with the runtime migrator; trigger as custom SQL; no `push`; local DB init file; CI marks its own DB | 05 §3, §6; 06 §1 |
| 9 | Major | Config and log filtering assumed one web process | Accepted: `webConfig` / `jobsConfig` (jobs get no Anthropic, OAuth or KMS access); observability bootstrap in both | 05 §7, §8; 06 §10 |
| 10 | Major | Several pieces had no home (prompt builder, flags, cipher, i18n, middleware, service worker, setup script, support-resources check) | Accepted: each has a named slot | 05 §6 |
| 11 | Minor | Content read at runtime wouldn't be traced; the static support page had two owners | Accepted: YAML compiled to TS at build; one `renderSupportPage()` for S3 and in-app | 06 §11 |
| 12 | Minor | Test layout didn't match the coverage gates | Accepted: co-located unit and integration tests; in-process safety script; globs match the new paths | 05 §6; 06 §12 |

**Portfolio read (applied):** the strong parts (fail-closed root, DB-trigger second guard, a spend ceiling with real arithmetic, one image) were buried in long docs. Added a README with the pitch, an architecture diagram and a reading order; eight ADRs in [`docs/adr/`](../adr/); and the dependency rule as a named `architecture` CI job.

**Held up:** one deployable and one image; no Turborepo; ports and adapters with a composition root; feature folders over atomic design; safety as a pure module with one normaliser; content as versioned data; jobs with no HTTP endpoint; `infra/terraform`; the one-way dependency direction.
