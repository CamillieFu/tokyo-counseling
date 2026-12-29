# 05. 基本設計 (basic design)

Status: **draft for review** · Previous: [04. Data flow](04-data-flow.md) · Next: [06. 詳細設計 (detailed design)](06-detailed-design.md)

How Hidamari is built: architecture, stack, module boundaries, security, observability, screens and infrastructure. Requirements are in [01](01-requirements.md), entities in [02](02-core-entities.md), the API in [03](03-api.md), flows in [04](04-data-flow.md).

## 1. This repo vs production

Hidamari is a portfolio project with no spend (02 E10). **It's designed and built production-first**, as if it were launching. Running it locally is best-effort: not everything will work without paid services, and that's expected. Three rules:

1. **Production is the target.** The Anthropic client, AWS KMS encryption, RDS, ElastiCache and the LINE / Google / Apple sign-in are the primary, fully implemented and tested code paths. Nothing is designed around the local setup.
2. **Locally, missing pieces fall back** to something simpler instead of crashing (table below). A fallback is an adapter behind the same interface, never a "demo mode" inside the app logic. **One image runs everywhere**, so the guard can't depend on the build (`next build` always sets `NODE_ENV=production`). Instead it depends on a runtime setting that only Terraform sets: with `HIDAMARI_ENV=production`, the app **refuses to start** if any fallback is configured (mock model, local key, test sign-in, in-memory limits) or if a production value such as `KMS_KEY_ID` is missing. It fails closed: an unknown or missing `HIDAMARI_ENV` is treated as production unless `docker-compose.yml` sets `HIDAMARI_ENV=local` (§5).
3. **Every difference from production is written down** (§3), with the choice that would be made if this were funded, and why.

**What happens locally when something is missing:**

| Missing locally | Fallback | What still works | What doesn't |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Mock Claude (scripted replies) and a mock classifier | The whole flow: streaming, crisis rules, support card, teen mode, limits | Real conversation quality |
| AWS KMS | Local key from `.env.local` | Encryption and decryption of notes | KMS audit trail, key rotation |
| OAuth app credentials | That provider's button is hidden; the test sign-in (`HIDAMARI_ENV=local` only) is available | All signed-in features | Real LINE / Google / Apple sign-in. Google and LINE work if you register free apps; Apple needs a paid account. |
| Redis (Valkey) | In-memory rate limits | Rate limiting on one instance | Shared limits |
| Postgres | **No fallback**: signed-in features are switched off and the UI hides them | Anonymous chat | Memory, next steps, accounts |
| Web Push keys (VAPID) | Push switched off | Check-ins on the next visit | Reminders |

`docker compose up` brings up Postgres and Valkey, so in practice only the first three fallbacks are used.

```mermaid
flowchart LR
  subgraph Code["Same application code"]
    App["Next.js app<br/>domain + use cases"]
  end
  subgraph Local["Local: docker compose up (free)"]
    L1["Mock Claude"]
    L2["Local key file"]
    L3["Postgres container"]
    L4["Valkey container"]
    L5["Test sign-in"]
  end
  subgraph Prod["Production design: Terraform, AWS Tokyo"]
    P1["Anthropic API"]
    P2["AWS KMS"]
    P3["RDS Postgres"]
    P4["ElastiCache Valkey"]
    P5["LINE / Google / Apple"]
  end
  App --> L1 & L2 & L3 & L4 & L5
  App -.-> P1 & P2 & P3 & P4 & P5
```

---

## 2. Architecture

### Production (designed, not deployed)

```mermaid
flowchart TB
  User["Phone browser"] --> CF["CloudFront + AWS WAF<br/>TLS, static assets<br/>rate rules"]
  CF -. "origin down" .-> S3["S3 static<br/>support page"]
  CF --> ALB["Application<br/>Load Balancer<br/>CloudFront-only"]
  subgraph VPC["VPC, ap-northeast-1 (Tokyo), 2 AZs"]
    ALB --> ECS["ECS Fargate<br/>Next.js app<br/>2+ tasks"]
    ECS --> RDS[("RDS Postgres<br/>Multi-AZ<br/>encrypted")]
    ECS --> EC[("ElastiCache<br/>Valkey")]
    SCH["EventBridge<br/>Scheduler"] -- "RunTask" --> JOB["Job task<br/>same image"]
    JOB --> RDS
  end
  subgraph AWSM["AWS managed, Tokyo"]
    KMS["AWS KMS<br/>data-key wrapping"]
    SM["Secrets Manager"]
    CW["CloudWatch<br/>logs (no content)<br/>metrics, alarms"]
  end
  subgraph EXT["Outside AWS"]
    ANT["Anthropic API<br/>(US)"]
    IDP["LINE / Google<br/>/ Apple"]
  end
  ECS --> AWSM
  ECS --> EXT
```

**The request path, hop by hop** (each of these would otherwise break streaming or safety):

| Hop | Setting | Why |
|---|---|---|
| CloudFront | `/api/*`: caching off, only the headers the app needs forwarded (including `Origin` and `CloudFront-Viewer-Address`, never `Host`); `/api/internal/*` blocked | Streams pass through unbuffered; the Origin check works; internal routes aren't reachable from outside |
| CloudFront error pages | 502, 503 or 504 from the origin (the API never uses these for its own errors, 03 §10) → a static support page on S3 (rendered from `src/content/support-resources.ts` at build, no scripts) | **Hotline numbers stay reachable even when every app task is down** |
| AWS WAF | Body-inspecting managed rules (`SizeRestrictions_BODY` blocks bodies over 8 KB, plus XSS/SQLi rules on free text) set to **count only** for `/api/chat*`. Rate rules set well above the app's own limits. Custom block response = the static support page. | A Japanese conversation passes 8 KB after a few turns; and a WAF block must never hide the support contacts (03 §11) | **As built:** the managed rules only count and label; two rules of ours block on those labels outside `/api/chat*`, so every block answers with the support page.
| ALB | Security group allows only CloudFront's managed prefix list; requests must carry a secret origin header set by CloudFront | Nobody can bypass the WAF by calling the ALB directly |
| App | Client IP read only from `CloudFront-Viewer-Address` (never the client-controllable start of `X-Forwarded-For`); compression off for `/api/chat`; `Cache-Control: no-store, no-transform` on streams ⚠ verify Next.js compression doesn't buffer streamed route output | Per-network rate limits can't be spoofed; streams aren't held back by gzip |

**Why containers on ECS Fargate rather than serverless functions:**
1. **The same image runs everywhere.** Next.js builds to a standalone Node server in a Docker image; that exact image runs under `docker compose` locally and on Fargate. Only runtime settings differ (`HIDAMARI_ENV`, credentials), and the startup guard stops a production task from running with any local fallback (§5).
2. Replies stream for several seconds while the safety classifier runs alongside; a long-lived server does this with no platform limits.
3. Pooled database connections, without needing RDS Proxy.
4. No cold starts delaying the first words of a reply (NFR-U3).

**As built: the image** (`Dockerfile`):
- **Three stages:** dependencies from the lockfile, the Next.js build, and a runtime holding only the standalone server (about 40 MB on top of Node).
- **The base image** is pinned by digest: `node:24.23.0-alpine3.24`.
- **It runs as the unprivileged `node` user.**
- **No package managers in the final image:** npm, corepack and yarn are removed, and the Alpine security updates are applied at build. The first scan found 22 known holes in npm's bundled `tar` and 7 in Alpine packages; the app needs none of them.
- **Health check:** on `GET /api/health`. It answers `ok` only if the composition root starts, so a task the environment guard refuses never receives traffic.
- **`.dockerignore`** keeps every `.env` file, the git history and the docs out of the image. Secrets are only ever read at start.

**The trade-off: fixed cost at low traffic.** Fargate keeps tasks running, plus a load balancer and a NAT gateway, even with no users. Lambda (via OpenNext, with response streaming) would cost almost nothing when idle, but builds differently from local, needs RDS Proxy for connections, and has cold starts. Lambda is the right call if idle cost matters most; Fargate is chosen here for production parity. Ways to reduce the fixed cost:
- **VPC endpoints** for ECR, Secrets Manager, KMS and CloudWatch Logs, plus an **S3 gateway endpoint** (container image layers are pulled from S3), so AWS traffic doesn't go through the NAT gateway (only Anthropic and the sign-in providers need it) ⚠ They cost money themselves: six interface endpoints in two zones run about $120 a month, likely more than the NAT data they save at low traffic. They stay for keeping AWS traffic private, not for cost.
- **Minimum of 2 tasks** stays (two AZs), because the CloudFront fallback page covers outages but not normal chat; dropping to 1 would be the next saving if availability mattered less
- **Graviton (ARM) tasks**, which are cheaper per vCPU

### Local

```mermaid
flowchart LR
  B["Browser<br/>localhost:3000"] --> App["app container<br/>Next.js"]
  App --> PG[("postgres")]
  App --> RD[("redis")]
  CRON["scheduler container<br/>runs jobs every 5 min"] --> PG
  App --> MOCK["Mock Claude<br/>(in-process)"]
```

`docker compose up` starts everything, with `HIDAMARI_ENV=local`. Setting `ANTHROPIC_API_KEY` in `.env.local` switches to the real API. Nothing else changes.

---

## 3. If this were funded: production choices

What this repo does, what production would do, and why. Costs are deliberately not guessed here. CI runs an estimate from the Terraform instead (§11), marked ⚠ until it's set up.

| Concern | In this repo | In production | Why |
|---|---|---|---|
| **App hosting** | Docker container | ECS Fargate, 2+ tasks across 2 Tokyo AZs, autoscaling on CPU and request count | Streaming, pooled DB connections, no cold starts; two AZs survive one data-centre outage |
| **Edge** | None | CloudFront + AWS WAF (managed rules tuned for chat bodies, a rate rule per address above the app limits (per IPv6 /64 is ⚠ a later refinement)), S3 static support page for errors and WAF blocks | TLS, caching static files, an outer rate limit before requests cost money, and hotlines that survive an outage |
| **Database** | Postgres container | RDS Postgres, Multi-AZ, encrypted with KMS, point-in-time recovery (7 days) | Managed backups and failover; mental-health data deserves both |
| **Rate-limit store** | Valkey container | ElastiCache for Valkey (AWS's default engine, cheaper than Redis OSS; encryption in transit and at rest; IAM auth) | Shared counters across tasks |
| **Encryption keys** | A local 256-bit key from `.env.local` | **AWS KMS envelope encryption**: KMS wraps per-user data keys; the master key never leaves KMS; key rotation yearly | A stolen database dump is useless without KMS access, which is logged in CloudTrail. **Not** crypto-shredding: the wrapped keys live in the same database, so a backup holds both (see §7). True crypto-shredding would need a key store that isn't backed up, e.g. a separate table store with backups off, at the cost of losing keys on a disaster. |
| **Secrets** | `.env.local` (gitignored) | AWS Secrets Manager, read at task start through the task's IAM role. RDS manages its own master password (`manage_master_user_password`); Valkey uses IAM auth, so neither password exists in Terraform | No secrets in images, env files or Terraform state |
| **Claude** | Mock with scripted replies | Anthropic API: `claude-sonnet-5-5` for replies (effort `low`; every refusal treated as a crisis signal, 06 §6), `claude-haiku-5-5` for the safety classifier (effort `low`, thinking off, structured output), with a **zero-data-retention agreement** (D2) and a monthly spend limit | Quality and tone for replies; speed and cost for classification; ZDR removes the 30-day copy. Settings in 06 §5–6. |
| **AI budget** | $0 (mock) | Set the monthly budget `B` from expected traffic. Rough scale (⚠ estimates from current prices, ~$0.01–0.02 per typical turn with caching): $500/month ≈ 800–1,600 turns a day (a small pilot); 1,000 conversations a day ≈ $6,000–12,000/month. The daily dollar budget and gradual slowdown (06 §8) keep a busy day from cutting everyone off at once. | LLM cost dominates everything else in this design |
| **Sign-in** | Test sign-in (`HIDAMARI_ENV=local` only); Google and LINE work on localhost if registered | LINE, Google and Apple (requires the Apple Developer Program, about $99/year) | Apple sign-in is fully implemented and unit-tested, but can't run without the paid account |
| **Scheduler** | `scheduler` container running the job command every 5 minutes | EventBridge Scheduler → **ECS RunTask** of the same image, overriding its `CMD` with `["node", "jobs/run.mjs", "check-ins"]` (jobs are bundled with esbuild into the image next to the standalone `server.js`, because Next's standalone output only includes the web server) |
| **Migrations** | `node jobs/run.mjs migrate` on `docker compose up` | A one-off `migrate` RunTask (Drizzle's runtime migrator, no `drizzle-kit` in the image) before each deploy. The test-sign-in trigger is a custom-SQL migration; there's no `drizzle-kit push`, which would skip it. | No HTTP endpoint and no shared secret: jobs aren't reachable from the internet at all. Confirmed in the `scheduler` module: Scheduler calls ECS `RunTask`, an AWS API, never a URL (§10) |
| **Kill switch** | Environment variable | An AWS AppConfig (or SSM Parameter Store) value the app reads every 30 s | Takes effect without a redeploy |
| **Logs and metrics** | Console (structured JSON) | CloudWatch Logs (90-day retention, no message content), metrics and alarms to SNS → email / phone. CloudFront, ALB and WAF access logs: **off by default**; when on for an investigation, 7-day retention | §8 |
| **Error tracking** | Console | Server-side error tracking with field allowlisting (no request bodies), e.g. self-hosted or a vendor with a Tokyo/EU region and DPA | No browser SDK, because NFR-SEC4 forbids third-party scripts |
| **Domain and TLS** | `localhost` | Route 53 domain, ACM certificate, HSTS preload | |
| **Deploys** | None | GitHub Actions → ECR → ECS, using GitHub OIDC (no long-lived AWS keys), a rolling deploy (new tasks before old ones stop) with automatic rollback when new tasks fail their health check (blue/green with CodeDeploy is ⚠ the later upgrade). Both task sets count toward the spending ceiling's task maximum (03 §11). | The deploy job exists in CI but is disabled (§11) |
| **People and process** | — | A 弁護士 review before launch (legal checklist); quarterly hotline re-verification; an incident runbook (legal L4); a penetration test before launch; an on-call rota for alarms | The safety of the product depends on these as much as on the code |

---

## 4. Tech stack

| Layer | Choice | Rejected | Why |
|---|---|---|---|
| Framework | **Next.js (App Router), TypeScript strict** | Remix, separate SPA + API | One deployable; streaming route handlers; server components keep secrets server-side |
| Styling | **CSS Modules** (built into Next.js) plus design tokens as CSS custom properties in `src/ui/tokens.css` (colour, spacing, type, radius; light and dark) | Tailwind, CSS-in-JS, component libraries | **No third-party CSS libraries** (owner's rule). Zero dependencies, scoped styles, clean markup, works with a strict CSP (no injected style tags). Tokens give the consistency a utility framework would. |
| Validation | **zod** at every boundary | Hand-written checks | One schema shared by route, client and tests |
| Database access | **Drizzle ORM + drizzle-kit migrations** | Prisma | Thin, SQL-shaped, no separate engine binary; quick cold starts |
| Database | **Postgres 16** | DynamoDB, Firestore | Relational data and transactional delete (02 E9) |
| Rate limits | **Valkey** (Redis-compatible; "Redis" elsewhere in the docs means this store), sliding window | Postgres counters | Fast per-request checks with expiry |
| LLM SDK | **`@anthropic-ai/sdk`** | Raw HTTP | Streaming helpers, typed errors, retries |
| OAuth | **`arctic`** (small OAuth 2.0 / OIDC client) plus our own sessions | Auth.js | Consent before account creation, `openid`-only scopes and no stored profile data are awkward in Auth.js (decided) |
| Unit and integration tests | **Vitest**, Testing Library | Jest | Fast, ESM-native |
| End-to-end tests | **Playwright** (mobile viewports) | Cypress | WebKit coverage matters: many users are on iPhone |
| Lint and format | ESLint (typescript-eslint strict), Prettier | | |
| Package manager | **pnpm** | npm | Strict dependency resolution |
| Infrastructure | **Terraform** (AWS provider) | CDK, Pulumi | The most widely used; plain, reviewable plans |
| Hosting compute | **ECS Fargate** | Lambda, App Runner | §2. App Runner was simpler but is not recommended for new projects in every region and has less control over networking ⚠ check status |

---

## 5. Module boundaries (ports and adapters)

The domain and use cases never import a vendor SDK. They depend on **ports** (interfaces). Adapters implement them, and one composition root picks adapters from configuration.

| Port | Production adapter | Local / test adapter |
|---|---|---|
| `ChatModel` (stream a reply) | `AnthropicChatModel` | `MockChatModel` (scripted by input patterns, deterministic) |
| `SafetyClassifier` | `AnthropicSafetyClassifier` (Haiku, effort `low`, thinking off, structured output, no SDK retries, 2 s hard abort) | `MockSafetyClassifier`; `NullSafetyClassifier` (rules only, used when the classifier fails) |
| `CrisisRules` | `PatternCrisisRules` (ja/en patterns from the principles library) | same |
| `KeyProvider` (wrap and unwrap data keys) | `KmsKeyProvider` | `LocalKeyProvider` (key from env) |
| `FieldCipher` (AES-256-GCM with AAD, DEK cache, 06 §2) | `NodeFieldCipher` (`node:crypto`) over a `KeyProvider` | same |
| `TokenSigner` (conversation token and reply signatures, 06 §3) | `HmacTokenSigner` (`node:crypto`) | same, with keys from `.env.local` |
| `RateLimitStore` | `RedisRateLimitStore` (ElastiCache for Valkey, Redis-compatible) | `RedisRateLimitStore` (Valkey container); `MemoryRateLimitStore` (fallback, tests) |
| `SpendLedger` (daily spend slots, 06 §8) | `PostgresSpendLedger` | `MemorySpendLedger` (local, tests) |
| `RuntimeFlags` (kill switch) | AppConfig / SSM, read every 30 s | environment variable |
| `UserRepository`, `StoredConversationRepository`, `MemoryNoteRepository`, `NextStepRepository`, `ConsentRepository` | Drizzle + Postgres | same, against the Postgres container; in-memory fakes for unit tests |
| `Metrics` (feedback and usage counters, aggregates only) | Drizzle + Postgres | in-memory |

**The Anthropic gate is an adapter, not a port.** `GatedAnthropic` is a decorator inside `adapters/anthropic` that wraps the Anthropic client used by `AnthropicChatModel`, `AnthropicSafetyClassifier`, wrap-up and the notes writer (`update-notes`, in the job's own process). It applies the per-instance caps to **every** HTTP attempt (including retries), passes the request's abort signal through, and records spend in the `SpendLedger`. The **policy** it applies (the `D` formula, slowdown tiers, crisis-reserve shares) is pure code in `src/core/spend`, so it's unit-tested without any I/O.
| `IdentityProvider` | `LineProvider`, `GoogleProvider`, `AppleProvider` | `DevIdentityProvider` (see §7) |
| `PushSender` | Web Push (VAPID) | Web Push to localhost; fake in tests |
| `Clock`, `IdGenerator` | system | fixed, for tests |

**The composition root refuses unsafe combinations at startup.** Unless `HIDAMARI_ENV=local` is set explicitly, it treats the environment as production and throws if the mock model, the local key provider, the test sign-in or the memory rate-limit store is configured, or if `KMS_KEY_ID`, `DATABASE_URL` or `REDIS_URL` is missing. Only `docker-compose.yml` sets `HIDAMARI_ENV=local`; Terraform sets `production`. The same image therefore can't run in production with a fallback, even if a task definition is wrong.

---

## 6. Repository layout: a modular monolith

**One package, one deployable, organised around the real invariants.** Microservices would add network hops and failure modes for no gain (one product, one request path, one database, one transaction for "delete everything"). A multi-package monorepo was considered and rejected: with one deployable and no second consumer, it adds config surfaces without enforcing anything a lint rule can't (ADR 0001, from the fourth review). The domain modules are where the rules actually live: **safety** (normaliser, match and exclusion rules, a classifier that can't close a flag), **memory** (`avoid` ⇒ `careful`, one open step, the E6 filter) and the **spend** policy.

```
tokyo-counseling/
├─ app/                        Next.js routes and pages (thin: parse → use case → respond)
├─ proxy.ts                    CSP nonce per page (Next 16 proxy); imports no composition root
├─ instrumentation.ts          starts the root once (nodejs runtime): log filter, spend-slot lease,
│                              runtime-flag poll, SIGTERM checkpoint
├─ jobs/run.ts                 job entry: check-ins, purges, migrate; bundled with esbuild into the image
├─ public/                     sw.js (push service worker, first-party) and the web app manifest
├─ src/
│  ├─ core/                    pure TypeScript + zod only: no I/O, no node:crypto, no Next.js
│  │  ├─ safety/               normaliser, match + exclusion rules, teen detection, flags → contacts (a leaf)
│  │  ├─ conversation/         message rules, token payload, the "ongoing" definition
│  │  ├─ memory/               notes, relevance, E6 filter, next-step rules
│  │  ├─ account/              consent rules, teen marker, deletion rules
│  │  ├─ spend/                pure policy: D formula, slowdown tiers, crisis-reserve shares
│  │  └─ contracts/            zod schemas shared by routes, the browser and tests (browser-safe)
│  ├─ application/             use cases that orchestrate core through ports:
│  │                           SendMessage, WrapUp, UpdateNotes, CloseNextStep, DeleteEverything…
│  ├─ ports/                   ChatModel, SafetyClassifier, TokenSigner, FieldCipher, KeyProvider,
│  │                           SpendLedger, RateLimitStore, RuntimeFlags, repositories, Metrics…
│  ├─ adapters/                anthropic (+ GatedAnthropic), mock, crypto (+ local keys), aws (KMS, SSM),
│  │                           db (Drizzle schema, migrations, spend ledger, metrics), valkey, oauth, push, flags
│  ├─ principles/              system-prompt builder (FR0)
│  ├─ content/                 reviewed data as typed TS, zod-validated on load: support-resources, principles
│  ├─ config/                  webConfig / jobsConfig + the shared fail-closed HIDAMARI_ENV guard
│  ├─ observability/           allowlist logger + console patch; the first call in web and in jobs
│  ├─ composition/             builds the root once, memoised on globalThis (survives HMR and repeat imports)
│  ├─ i18n/                    ja / en UI strings
│  └─ ui/                      primitives/ (Button, Sheet, VisuallyHidden, tokens.css)
│                              + feature folders: chat/ support/ memory/ consent/
├─ docker/postgres/initdb/     01-local.sql: marks the local database (test sign-in allowed)
├─ infra/terraform/            §10
├─ scripts/                    legal-review/, support-links/, build-support-page, setup-local
├─ tests/e2e/                  full docker-compose stack only
├─ docs/  docs/adr/            design docs, review logs, architecture decision records
├─ Dockerfile                  one image: Next.js standalone server + bundled jobs/run.mjs + migrations
└─ docker-compose.yml
```

**Dependency rules** (enforced by ESLint import rules in a visible `architecture` CI job):

| Module | May import |
|---|---|
| `src/core/**` | zod, and other `core` modules; `safety` imports nothing else in core |
| `src/application/**` | `core`, `ports` |
| `src/adapters/**` | `ports`, `core/contracts`, vendor SDKs |
| `src/composition/**`, `instrumentation.ts`, `jobs/run.ts` | anything (the only place adapters are wired) |
| `app/**` | `application`, `contracts`, `ui`, `composition` (server files only) |
| `src/ui/**`, client components | `contracts`, `i18n`, `ui`; **never** `node:crypto`, adapters or `composition` |
| `proxy.ts` | `app/_http` header builders only; never `composition`, adapters or use cases |

**Tests sit next to the code:** `*.test.ts` (unit) and `*.int.test.ts` (integration, against Postgres and Valkey). The NFR-S4 safety script runs **in-process** through the local composition root (mock model, real rules), and can be pointed at the real model for manual runs. Only `tests/e2e` needs the full stack.

**`server-only` is imported only in Next.js server modules** (`app/**` server files and `src/composition`). Shared code stays runtime-neutral, because the `server-only` package throws when loaded outside the React server environment, which is exactly how `jobs/run.mjs` and Vitest load code. Vitest aliases it to an empty module.

---

## 7. Security design

| Area | Design |
|---|---|
| **Secrets** | Read once at startup through typed, **per-process** config schemas (`webConfig`, `jobsConfig`, zod) sharing one fail-closed guard. Jobs get only what they need: the database, plus VAPID for `check-ins`, and the Anthropic key and KMS decrypt for `update-notes` in its own task definition (§3). No job gets the OAuth secrets, matching least-privilege IAM per task. Missing or malformed values stop startup. Never logged; never sent to the browser (`server-only` in Next.js server modules, §6). |
| **Encryption at rest** | Stored conversations (ADR 0009), note text, step plans and reflections use AES-256-GCM with a random 96-bit IV per value and the record ID as associated data, so a ciphertext can't be moved to another row. Each user has a data key, wrapped by the `KeyProvider` (KMS in production); the unwrapped key is cached in memory per user for 5 minutes, so a signed-in chat doesn't call KMS on every message. **This protects against a stolen database dump** (useless without KMS). **It is not crypto-shredding:** the wrapped keys are in the same database, so a backup or point-in-time restore contains both, and the KMS key is still live. Deleted users' data can remain readable in backups for up to the 7-day recovery window; the deletion screen says so (02 User). |
| **Sessions** | Random 256-bit session ID in an `HttpOnly; Secure; SameSite=Lax` cookie; only its SHA-256 hash is stored. 30-day maximum, 7-day idle (03 §1). Rotated on sign-in. |
| **OAuth** | Authorization code flow with PKCE, `state` and `nonce`; ID-token signature, issuer, audience and expiry verified. Only the stable subject is kept. |
| **Test sign-in** | A `DevIdentityProvider` that signs in as a fixed test user, for demos. Enabled only when `HIDAMARI_ENV=local` **and** `HIDAMARI_DEV_LOGIN=1`. Anywhere else the composition root throws at startup (§5), and the database rejects the `dev` provider in production (a check tied to a setting written by the migration in production, 06 §1). Unit tests assert each. |
| **CSRF** | `SameSite` cookies + Origin check on mutating requests; Apple's callback is protected by `state` and `nonce` instead (03 §1). |
| **Headers** | Strict CSP with per-request nonces (`script-src 'nonce-…' 'strict-dynamic'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`), HSTS, `Referrer-Policy: no-referrer`, `Permissions-Policy` denying camera, microphone and location, `X-Content-Type-Options: nosniff`. No third-party scripts. Nonces mean every HTML page is rendered per request (no static caching of pages), which is fine for one screen; the S3 fallback page has no scripts at all, so it needs no nonce. **As built:** `proxy.ts` sets the CSP on pages, `next.config` the fixed headers on every response (`app/_http/security-headers.ts`). `style-src-attr 'unsafe-inline'` lets React render style attributes (which can't run script; the accepted risk is that injected HTML could restyle or hide things, such as the support card, which React's escaping makes unlikely); `<style>` elements still need the nonce. The static support page gets its own CloudFront policy that allows no scripts at all. Development alone adds `'unsafe-eval'`, un-nonced styles and the reload socket. |
| **Edge** | ALB reachable only from CloudFront; client IP only from `CloudFront-Viewer-Address`; `/api/internal/*` doesn't exist (jobs run as containers) and is blocked at CloudFront anyway (§2). |
| **Input** | zod schemas at every route; plain-string messages only (no images or files); grapheme-based length limits (03 §4). |
| **Dependencies** | Lockfile committed; Dependabot; `pnpm audit` and a container image scan in CI. |
| **Abuse** | Rate limits and budgets (03 §11), WAF in front in production. |

---

## 8. Observability without content

- **Structured logs with an allowlist.** The logger only accepts known fields (route, status, duration, error code, mode, flag categories, classifier latency). Anything else is dropped, so message text can't leak into logs by accident.
- **Everything else that writes to stdout goes through the same filter.** Next.js, Node and libraries print uncaught errors, stack traces and `console.*` straight to stdout, which the ECS log driver ships to CloudWatch. At startup, `src/observability` is the **first call in both entry points** (`instrumentation.ts` for web, `jobs/run.ts` for jobs): `console.*` and the uncaught-error handlers are replaced with versions that log only the error class, a fingerprint and the route, never error messages or arguments (which can echo input).
- **Edge access logs** (CloudFront, ALB, WAF) record client IPs, so they're **off by default** and turned on only for an investigation, with 7-day retention.
- **Test:** a sentinel message is sent through every route, including paths that throw, and must never appear in any log line.
- **Metrics:** reply latency (first token, p50 and p95), classifier latency and failure rate, support-card shows by category, rate-limit hits (should be near zero for real people), daily-budget level per instance and slowdown activations, 5xx rate, Anthropic spend per day.
- **Alarms (production):** classifier failure rate above 5% (the safety net is weakened), refusal rate by category for the reply model and the classifier (each refusal shows crisis contacts, so a spike means many people in distress or a prompt problem), spend-slot lease failures, 5xx above 1%, spend approaching the monthly limit (alerts at 50%, 80% and 95%), Valkey unreachable (the app is on fallback limits), per-instance Claude cap being hit, database failover.
- **Spend is measured by us.** AWS Budgets can't see direct Anthropic API spend, so the spend metric sums the token counts in every Anthropic response (`usage`) priced at the current rates. Anthropic's own console limit is the backstop (⚠ confirm whether the console offers spend notifications, or poll the Admin API cost report).
- **Spending ceiling:** the eight layers in 03 §11 (A14). The ECS service's maximum task count (including the extra task set during a blue/green deploy) is part of that ceiling, so it's set in Terraform, not left to autoscaling defaults.
- **Tracing:** OpenTelemetry spans around the reply, the classifier and DB calls, without content attributes. Auto-instrumentation's default client-address and URL attributes are removed.

---

## 9. Screens

One screen, with sheets that slide over it.

```
┌──────────────────────────────┐
│ 陽だまり        [話せる場所] [×]│  ← support link always visible; [×] = quick exit
│ AI・内容は保存されません  ⓘ    │  ← first-visit notice (FR3); signed in: 「次に話すときのために、暗号化して保存します」
├──────────────────────────────┤
│                              │
│  ひだまり: こんにちは。…         │
│                              │
│           最近よく眠れなくて   │
│                              │
│  ひだまり: そうなんだ、…        │
│                              │
│  ┌ 話せる場所 ───────────────┐ │  ← support card, inline when flagged
│  │ いのちの電話  [電話する]     │ │
│  └──────────────────────────┘ │
├──────────────────────────────┤
│ [今日はここまで]    [はじめから] │
│ ┌──────────────────────┐ [送信]│  ← composer, IME-safe, safe-area padding
│ └──────────────────────┘       │
└──────────────────────────────┘
```

| Sheet | Opens from | Contents |
|---|---|---|
| 話せる場所 / Talk to someone | Header link, support card | All verified contacts for the current flags, tap-to-call or tap-to-chat; "for someone else" section (FR5.1) |
| Wrap-up | 今日はここまで | Teen: the feelings note to copy. Signed in: a proposed next step, approvable; notes are written after the conversation (ADR 0009). Anonymous: optional sign-in offer. |
| サインイン / Sign in | Header link and a line on the welcome screen (signed out, adult mode) | One button per sign-in method; 18+ only, and the chat works without it (FR11.1) |
| アカウント / Account | Header link (signed in) | Nickname, sign-in method, the day an unused account is deleted, sign out (here or every device), delete everything behind a second confirmation (FR11.6) |
| Consent | After first sign-in (its own page, `/sign-up`) | What is stored and why (conversations for 90 days as context, notes with no screen, the retention periods), what the provider learns, the transfer to Anthropic in the US with the PPC link; 18+ checkbox, four consents, none pre-ticked; nickname (03 §5) |
| Check-in buttons | Inline during a check-in | できた / 少しできた / まだ / やめておく (03 §7) |

Accessibility (NFR-U2): every sheet traps focus and closes with Esc; new replies are announced through a polite live region; contrast meets WCAG 2.2 AA; motion respects `prefers-reduced-motion`; text scales to 200%.

**As built (phase 1, anonymous).** `src/ui/chat/` holds the screen; its rules live in plain modules (`conversation.ts` reducer, `session.ts` storage and idle wipe, `client.ts` request and NDJSON reading), unit-tested without a browser; the React components are thin and are covered by the e2e suite to come. Sheets are native modal `<dialog>`s (focus trap, inert background, Esc to close). The chat renders only in the browser, because the conversation lives in this tab's `sessionStorage`. The verified contacts are bundled into the page on the server and looked up by ID. **Brand (neutral version, `docs/assets/brand/`):** the sleepy-sun mark in the header, the small dark icon as the browser-tab icon (it reads as a weather or sun app, which suits FR5.2's discretion), the light icon as the home-screen icon, and the brand palette as the tokens (Paper, Charcoal, Rust, Sand; Charcoal and Amber in dark mode). Every text pair passes WCAG AA, **including under simulated protanopia, deuteranopia and tritanopia** (Machado 2009, full severity; lowest 4.68:1, after darkening the dark-mode card so Amber text on it holds up for protanopia). Nothing relies on colour alone: links are underlined, the card has a border and an opening line, the two sides of the chat differ by position as well as colour, and in Windows high-contrast mode every button keeps an outline. 119 and 110 never carry a "Japanese only" label, so nothing discourages an emergency call. The quick exit is an × on every screen (the chat and `/privacy`), named 「すぐ閉じる」 for screen readers and explained in the welcome notice, plus Esc when no sheet is open and no IME conversion is being cancelled; it stops the reply and all saving before it leaves. In the app the privacy summary opens as a sheet, not a page, so there's no history entry for Back to return to. **For the UI pass (after the core is solid):** the welcome notice is too prominent and cools the conversation before it starts (developer feedback). FR3 still needs it before the first message, so shrink it to one quiet line, with the details and the quick-exit hint behind 「くわしく」; then a visual identity with a cool, cute logo (a patch of sunlight; the tab icon must stay neutral, nothing that reads as mental health, FR5.2), real-device testing and e2e tests. **Not yet:** the "for someone else" grouping in the support sheet (the screen doesn't receive flags, only contacts). The 「今日はここまで」 wrap-up is built (06 §9).

**As built (phase 2, slice 2b: account screens).** `src/ui/account/`, with the rules in plain modules again (`account-client.ts` for the API, `consent.ts`, `account-sheet.ts`, `sign-in-offer.ts`), unit-tested, and the components covered by `tests/e2e/accounts.spec.ts` against a real Postgres (CI's e2e job runs one; locally, set `E2E_DATABASE_URL` to a Postgres on localhost that is marked local, as the compose one is, or a throwaway one with `HIDAMARI_INTEGRATION_DB=1`; the setup empties its accounts). The text is in `src/i18n/account.ts`. The page passes the chat the sign-in methods on offer (only the test sign-in until slice 3) or nothing without a database; the chat then asks `GET /api/account` whether the person is signed in. Sign-in is offered in the header and on the welcome screen to a signed-out adult (FR11.1), never in teen mode or on the "support is still here" screen. The consent screen is its own page, `/sign-up` (404 without a database), with the quick exit and the language switch; the PPC and Anthropic links open in a new tab, so the ticked boxes stay. Delete everything clears this tab's conversation as well (04 §9), keeping the support contacts if the card was showing, as the idle wipe does; signing out keeps the conversation, as signing in does. Sign-in *replaces* the page rather than adding to history, so after a quick exit Back can't return to Hidamari; a delete already sent finishes and clears the tab even if the sheet is closed. The expired consent screen offers the sign-in methods again. A delete with a sign-in older than a day shows `recent_sign_in_required` with a button to sign in again.

---

## 10. Infrastructure as code

```
infra/terraform/
├─ modules/
│  ├─ network/        # VPC, 2 AZs, private subnets, NAT, interface endpoints (ECR, Secrets Manager, KMS, logs) + S3 gateway endpoint
│  ├─ edge/           # CloudFront (/api/* uncached, all headers forwarded, /api/internal/* blocked, secret origin header),
│  │                  #   WAF (body rules count-only on /api/chat*, rate rules above app limits, custom block page),
│  │                  #   S3 static support page for 502–504 and WAF blocks, ACM, Route 53
│  ├─ app/            # ECR, ECS cluster, Fargate service (min 2, max T), ALB (CloudFront prefix list only), task IAM role,
│  │                  #   AppConfig kill switch
│  ├─ data/           # RDS Postgres (Multi-AZ, KMS, PITR 7 days, manage_master_user_password), ElastiCache for Valkey (IAM auth)
│  ├─ secrets/        # KMS keys (data, logs), Secrets Manager entries (values set outside Terraform)
│  ├─ scheduler/      # EventBridge Scheduler → ECS RunTask (same image, job command) for each job in 06 §1
│  └─ observability/  # log groups (90 days), edge access logs off by default (7 days when on), metric filters, alarms, SNS topic
├─ envs/prod/         # composes the modules; backend: S3 + DynamoDB lock (declared, never initialised)
└─ .tflint.hcl
```

**As built** (`infra/terraform/`, Terraform 1.17.3, AWS provider 6.74.0, never applied):
- **`network`:** a VPC across two Tokyo zones. Public subnets hold only the load balancer and one NAT gateway (a second is the upgrade when availability matters more). The app and the data stores are in private subnets. Interface endpoints for ECR, Secrets Manager, KMS, Logs and SSM, plus the S3 gateway endpoint. The default security group allows nothing.
- **`secrets`:** two customer-managed KMS keys with yearly rotation. The data key covers RDS, ElastiCache, Secrets Manager, ECR and envelope encryption. The logs key covers CloudWatch Logs and the alarm topic. Empty Secrets Manager entries hold the app's secrets, each exposed to the task as an environment variable of the same name.
- **`data`:**
  - RDS Postgres 16, Multi-AZ: KMS, 7-day point-in-time recovery, a master password RDS manages, TLS only, and no statements in the logs.
  - ElastiCache Valkey 8: two nodes with failover, cluster mode disabled, TLS required, KMS at rest, and IAM auth for an app user limited to `rl:*` keys, with the `default` user switched off.
  - Both admit only the app's security group.
- **`app`:**
  - **Registry:** ECR with immutable tags, scanned on push.
  - **Service:** ECS Fargate on Graviton, 2 tasks minimum, autoscaling on CPU and requests. A deploy starts new tasks before stopping old ones, and rolls back if they fail their health check.
  - **Load balancer:**
    - accepts only CloudFront's addresses and refuses requests without its secret header
    - health check on `/api/health`
    - a 120 s idle timeout and a 120 s deregistration delay, so streaming replies finish during a deploy
  - **Roles:** the task role may read the kill switch, use the data key, and connect to Valkey; nothing else.
- **`edge`:**
  - **CloudFront:**
    - pages and API uncached, uncompressed and streamed
    - `/_next/static/*` cached
    - `/api/internal/*` refused at the edge
    - forwards only the headers the app needs, including `CloudFront-Viewer-Address`
    - HSTS preload and security headers
    - 502–504 replaced by the static support page from a private S3 bucket. This is why the app never answers 502–504 itself (03 §10).
  - **WAF:**
    - a per-address rate rule above the app's limits
    - AWS's common rules enforced everywhere except `/api/chat*`, where they only count
    - known bad inputs blocked
    - a block answers with a short page carrying 119/110 and a link to the full list
  - **Certificates and DNS:** ACM certificates (viewer in us-east-1, origin in Tokyo), and Route 53.
- **`observability`:** metric filters on the app's metric lines (never content). Alarms, to an encrypted SNS topic with email subscriptions, for:
  - classifier, reply and wrap-up failures
  - Valkey on the fallback
  - a missing viewer address
  - spiking refusals
  - `update-notes` failures, or any conversation waiting for notes for more than 7 days
  - app 5xx
  - fewer than two healthy tasks
- **`scheduler`:** EventBridge Scheduler starts each job in 06 §1 that exists so far (`purge-sessions` hourly; `purge-spend-slots` and `auto-delete-inactive` daily at 03:10 and 03:20 Japan time) as a one-off Fargate task in the app's cluster, from the app's image with the command overridden. The jobs have their own task definition, built for least privilege:
  - **Secrets:** only `DATABASE_URL` and `SUBJECT_HASH_KEY`.
  - **No task role,** so the job container has no AWS credentials at all.
  - **Network:** a security group that reaches only Postgres (which admits it; Valkey doesn't) and the AWS endpoints inside the VPC; nothing on the internet.
  - **A read-only root filesystem,** and a default command that only prints the job list, so a run without an override does nothing.
  - **Latest image:** the schedules name the task definition without a revision, so ECS runs the latest one, which the deploy job registers with each image (⚠ confirm on the first apply that Scheduler passes the revision-less ARN through). Terraform reads the image tag from the SSM parameter `/<name>/image-tag`, which the deploy job writes, so an apply that registers a new revision still runs the deployed image, never an old or missing one.
  - **Failures alarm to the SNS topic, once per failed run:** a run that couldn't start lands in a dead-letter queue after an hour of retries (SSE-SQS; schedule metadata only, so the data key stays out of the scheduler's reach); a dropped run or a lost dead letter alarms too. A run that exits non-zero, or whose task fails to start, matches an EventBridge rule whose events are kept in their own log group (task metadata only), with an alarm if that record can't be written. ⚠ Confirm whether a RunTask that returns 200 with `failures[]` (no Fargate capacity) counts as a Scheduler failure; if not, it starts no task and nothing alarms.
  - Later slices add their jobs to the module's `jobs` map as the data they delete arrives (07): `purge-old-conversations` and `purge-unused-notes` daily, and `update-notes` every 10 minutes.
  - **`update-notes` gets its own task definition**, because it's the one job that calls Anthropic: the Anthropic key as a secret, a task role allowed only `kms:Decrypt` on the data-key key, with a condition on the `user_id` encryption context (notes are encrypted with the unwrapped per-user key in the job's own process), and outbound HTTPS to the internet for Anthropic, besides Postgres. The purge jobs keep the locked-down definition above.
- **Checked in CI (`terraform` job):** `fmt -check`, `init -backend=false` and `validate`, `tflint` with the AWS ruleset, and Trivy's misconfiguration scan, where high or critical findings fail it. The few accepted exceptions are commented where they apply, each with its reason: access and WAF logs off by default, the public load balancer as CloudFront's origin, HTTPS out to Anthropic, and S3-managed encryption for the public support page.
- **Applied today, it would serve no chat.** The app's own guard refuses production until the KMS key provider and the Postgres spend ledger exist (phase 2). The secrets also start empty and must be filled before the first deploy. Because the app now builds its wiring as it starts and exits when refused (`instrumentation.ts`), no task would register: the load balancer would answer 503 and CloudFront would serve the static support page. The hotlines would stay reachable even then.
- **The Terraform state holds a secret:** CloudFront's origin header is stored in plain text in the listener rule and the distribution (`sensitive` only hides it in output), so the state bucket is sensitive. To rotate the header, set `origin_verify_next_secret` first, so the load balancer accepts both while CloudFront switches over.
- **Deploys and Terraform split the work:** the deploy job writes the image tag to `/<name>/image-tag`, registers task definitions for both the app and the jobs family, and runs `migrate` from the jobs family before switching the service. Terraform ignores which app revision is running and reads the jobs' image from that parameter, so a later `apply` never rolls production back.
- **Not yet:**
  - **Budget alarms** at 50/80/95% of B (06 §8), and the sign-in and push secrets (LINE, Google, Apple, VAPID): with phase 2.
  - **An ARM64 image check in CI:** production runs on Graviton, but CI builds and tests the amd64 image; the deploy job builds for `linux/arm64`.
  - **Until the app's Valkey IAM auth exists,** every rate-limit check falls back to memory in production and the `rate_limit_store_failure` alarm fires constantly; that's expected.
  - **The app's side of Valkey IAM auth:** a short-lived token from the task role. Today `REDIS_URL` is plain `rediss://`.
  - **`DATABASE_URL`:** a secret set outside Terraform until the app assembles it from RDS's managed secret.
  - **A read-only root filesystem:** Next.js writes its cache under `.next`.
  - **Rendering the static support page into its bucket:** the deploy job's step.
  - **The deploy job itself:** defined later and disabled.

Principles: least-privilege IAM per task; no public database or Valkey; all data stores encrypted with customer-managed KMS keys; **secret values never pass through Terraform**: Secrets Manager entries are created empty, RDS manages its own master password, and Valkey uses IAM auth, so no password appears in variables or state. The one exception is the CloudFront → ALB origin header, generated outside Terraform and passed in as a sensitive variable from Secrets Manager (⚠ check this keeps it out of state; otherwise rotate it as an operational task).

---

## 11. CI

| Job | What it checks | Needs money or credentials? |
|---|---|---|
| `lint` | ESLint, Prettier, `tsc --noEmit` | No |
| `architecture` | The dependency rules from §6 (ESLint boundary rules), as a separately named job with its own README badge, so a violation is visible on the PR | No |
| `content` | Part of `unit`: every crisis-rule example runs through the real normaliser and rules, and the support list's requirements are tests (02 §B, 06 §11) | No |
| `support-links` | Every support-contact link opens, ends on the expected domain and still shows the expected number or name; every entry verified within 6 months (NFR-S3). Runs when the list changes and **weekly on a schedule** | No (network only) |
| `unit` | Vitest, coverage gate | No |
| `integration` | Vitest against Postgres and Valkey service containers, including a streaming test with compression on | No |
| `safety-script` | NFR-S4 conversations, in-process through the local composition root (mock model, real crisis rules): support card, flags, teen mode, limits. **As built:** 27 conversations through the real routes and the screen's own reducer (`scripts/safety-review/`); `pnpm safety:review` runs them against Claude by hand | No |
| `e2e` | Playwright, mobile Chrome and WebKit, full docker-compose stack with mock Claude. **As built:** the production standalone server built fresh (in-memory limits, no compose needed), Pixel 7 and iPhone 14 profiles, 20 tests each: the notice, streaming, IME-safe Enter, start over, failures with Retry, the quick exit with Back, the idle warning and wipe to the support screen, the きもちメモ (open and private), many messages in a crisis, axe on the screen and every sheet, and the keyboard path | No |
| `legal-review` | Existing 6-month review check | No |
| `secret-scan` | Existing gitleaks job | No |
| `terraform` | `fmt -check`, `validate` (with `-backend=false`), `tflint`, a security scan (trivy config) | No |
| `cost-estimate` | ⚠ Infracost estimate from the Terraform, posted to the PR. Needs a free Infracost API key; skipped when absent. | Free key |
| `image` | Build the Docker image, scan it, and smoke-test it: start the web server, and run `node jobs/run.mjs --help` inside it to prove jobs are in the image. **As built:** build; Trivy scan (fixable high and critical vulnerabilities fail it); start the image with throwaway keys and the mock model; `GET /api/health` must answer `ok`, a real `/api/chat` turn must stream to `done`, and the process must not run as root. The jobs check comes with the jobs (phase 2). | No |
| `deploy` | **Defined but disabled:** GitHub OIDC → ECR push → ECS deploy, behind a protected `production` environment | Would need AWS |

---

## 12. Open questions carried into 05, answered

| From | Question | Proposal |
|---|---|---|
| 01 FR13.10, 02 User | How does an adult wrongly marked as a teen clear `teen_detected_at`? | The account sheet shows a gentle note with "this was a mistake": re-confirming 「18歳以上です」 clears it. A teen could also tap it, but that only re-enables memory and conversation storage, which they could get by making a new account anyway; teen *safety* behaviour in chats still comes from detection each conversation. Logged as a counter only. |
| 01 §8 | How long is anonymous feedback kept? | 2 years, as daily aggregates per library version; enough to compare versions (§D in 02). |
| 03 §9 | Scheduling | Scheduler container locally; EventBridge Scheduler → ECS RunTask in production. No HTTP endpoint for jobs. |

## 13. Decisions

| # | Decision | Outcome |
|---|---|---|
| B1 | Repo vs production | **Production-first.** One codebase; local running is best-effort, with fallback adapters for missing credentials (§1); every difference documented (§3) |
| B2 | Compute | ECS Fargate in Tokyo, 2+ tasks in 2 AZs (not Lambda) |
| B3 | Code structure (revised, fifth review) | **Modular monolith in one package**: `src/core` (zod-only domain modules: safety, conversation, memory, account, spend policy, contracts), one `application` use-case layer, ports and adapters, one composition root memoised on `globalThis` and started from `instrumentation.ts`. Boundaries enforced by ESLint in a visible CI job. One image runs web and the esbuild-bundled jobs. The root refuses fallback adapters unless `HIDAMARI_ENV=local` (fails closed). |
| B4 | Encryption | App-level AES-256-GCM with per-user data keys wrapped by KMS; protects against a stolen dump; **not** crypto-shredding (backups hold the wrapped keys), stated honestly |
| B5 | Sign-in | Our own flows with `arctic`; a test sign-in for demos, only with `HIDAMARI_ENV=local` |
| B8 | Edge (third review) | CloudFront-only ALB; WAF tuned for chat bodies and set above app limits; S3 support page for outages and WAF blocks; client IP from `CloudFront-Viewer-Address` |
| B9 | Jobs (third review) | EventBridge Scheduler → ECS RunTask; no HTTP endpoint for jobs |
| B10 | Model settings (third review) | Classifier: Haiku, effort low, thinking off, structured output, no retries, 2 s abort. Reply: Sonnet, effort low; any refusal (its server-side fallback doesn't cover `general_harms`) shows the support card, with no retry on another model. Every attempt goes through the per-instance cap. |
| B6 | Observability | Allowlisted structured logs, metrics and alarms, no content anywhere |
| B7 | IaC | Terraform modules for AWS Tokyo, validated and scanned in CI, never applied; deploy job disabled |
