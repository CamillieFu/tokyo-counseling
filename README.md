# Hidamari 陽だまり

<p align="center"><img src="docs/assets/brand/hidamari-logo.svg" width="160" alt="Hidamari: a sleepy sun resting on a patch of light"></p>

A quiet place to think out loud: a bilingual (Japanese / English) chat companion for people in Japan who rarely ask for help.

_Hidamari_ (陽だまり) is a warm patch of sunlight, a calm place to sit for a while. Asking for help is ordinary, not a weakness. Hidamari makes it feel that way, with Japan's cultural context (遠慮, 我慢, 迷惑をかけたくない) built into how it listens rather than spelled out. It's an AI, not a therapist: it never diagnoses, and when someone may be at risk it puts verified human support in front of them.

> **Status:** the design is complete and has been through five adversarial reviews; phase 1 (anonymous chat) is being built. This is a portfolio project: it's designed and built production-first for AWS Tokyo, but **not deployed**. The infrastructure is Terraform that CI validates and never applies, and it runs locally with `docker compose up` and a mock model.

## What it does

- **Anonymous chat** in the browser: nothing stored by Hidamari, wiped after 30 minutes idle, a quick-exit button for anyone whose phone may be checked.
- **Crisis support that doesn't depend on the AI:** server-side rules and a parallel safety classifier can each open a card of hand-verified hotlines; nothing can close it, and the model never writes a phone number.
- **A teen mode** (12–17, anonymous): helps put feelings into words and coaches the words to ask a trusted adult, with abuse disclosures routed to 189 and 110.
- **Optional sign-in for adults** (LINE, Google, Apple): conversations remembered as context (kept encrypted for 90 days, with short notes that fade over time), and small next steps with gentle check-ins (being redesigned as regular check-ups).

## Why Hidamari, and not just a general chatbot?

General assistants like Claude are capable, and you can talk through hard things with them. Hidamari is built for one situation they aren't shaped around: people in Japan who are struggling and would never call it that.

**1. Follow-through without setting anything up.** A general assistant can be made to check in on you, but only if you know how to set that up (scheduled tasks, reminders, saved instructions), and that's not something most people will do, least of all on a bad week. In Hidamari it's part of the conversation: agree one small next step (「ちいさな一歩」, framed as an if–then plan), and it checks in on how it went next time, with no guilt if it didn't happen. _Designed; coming in a later phase._

**2. Made for Japan's cultural context.** General chatbots mostly reflect Western habits: name the feeling directly, "reach out", see a therapist. In Japan the top reason people don't seek care is that they don't think they need it, and the biggest barrier is wanting to handle it alone ([R1](docs/01-requirements.md#references)). Hidamari is built around 遠慮, 我慢 and 迷惑をかけたくない in how it listens, not by explaining them back to you: it never brands itself as counselling, offers support implicitly (bringing to mind people who care) rather than pushing disclosure, and adapts to _what_ someone talks about, not who they are.

**3. Help that's real when it matters.** A chatbot that gives an outdated number or a dead link in a crisis lets someone down at the worst possible moment. In Hidamari the AI **never writes a phone number or a link**. The server picks contacts from a hand-verified list of official Japanese services, each with its source and the date it was checked. CI opens every link weekly and fails if a service has moved, closed or no longer shows its number; it already caught one listed service that had been suspended. Crisis detection runs on the server too, so the support card never depends on the AI noticing.

**4. A different aim: helping people help themselves.** Hidamari isn't a separately trained model. Its behaviour comes from a **principles library**: short, research-cited rules that build the system prompt, versioned like code so each change can be measured. Two of them shape everything:

- **Things, and people, can change.** Woven in quietly ("feelings shift", 「今はそう感じるんだね」), never as a lecture, and never as a promise.
- **Point outward, toward people.** Many assistants already nudge people away from depending on them. Hidamari goes a step further: when it fits, it offers, without being asked, to help someone **prepare and practise reaching out**. That means finding the words to tell a trusted adult, rehearsing what to say when calling 189, or how to talk to a friend who may be at risk. The goal is that the person needs Hidamari less, and the people around them more.

## Architecture

A **modular monolith**: one Next.js app and one container image, with a pure TypeScript core behind ports and adapters ([ADR 0001](docs/adr/0001-modular-monolith.md)).

```mermaid
flowchart TB
  U["Phone browser"] --> CF["CloudFront + WAF"]
  CF -. "app down" .-> S3["Static support page<br/>(every hotline)"]
  CF --> APP
  subgraph APP["Next.js on ECS Fargate (Tokyo)"]
    R["app/ routes"] --> UC["src/application<br/>use cases"]
    UC --> CORE["src/core<br/>safety · conversation · memory<br/>account · spend policy"]
    UC --> P["src/ports"]
    P --> AD["src/adapters"]
  end
  AD --> CL["Claude<br/>reply + safety classifier"]
  AD --> PG[("Postgres<br/>encrypted notes, spend slots")]
  AD --> VK[("Valkey<br/>rate limits")]
  AD --> KMS["AWS KMS"]
  JOBS["Jobs (same image)<br/>check-ins, purges, migrate"] --> PG
```

The dependency rule: `core` imports only zod; `application` imports `core` and `ports`; only the composition root wires adapters. A CI job enforces it.

## Where to start reading

1. **[Requirements](docs/01-requirements.md):** the problem in Japan, the principles, and every requirement with its research basis.
2. **[Basic design](docs/05-basic-design.md):** architecture, the production-vs-local story, security and observability.
3. **[Detailed design](docs/06-detailed-design.md):** schema, crisis rules, model settings, the spending ceiling, the test plan.
4. **[Decision records](docs/adr/):** the eight decisions that shape the system, each with its trade-offs.
5. **[Review logs](docs/reviews/):** what each adversarial review found and how it was resolved.

Once the code lands, read it in this order: the `SendMessage` use case → `src/core/safety` → `src/composition` (the fail-closed guard) → `src/adapters/anthropic` (the spend gate).

## Design highlights

- **Safety first, by construction:** two independent ways to open the support card ([ADR 0003](docs/adr/0003-crisis-detection-rules-plus-classifier.md)); every model refusal is treated as a crisis signal.
- **A provable spending ceiling:** daily budget slots leased in Postgres bound the worst day to about 5% of the monthly budget, whatever else fails ([ADR 0004](docs/adr/0004-spending-ceiling-with-leased-slots.md)).
- **Fail-closed configuration:** the same image refuses to run in production with any local fallback, backed by a database trigger ([ADR 0008](docs/adr/0008-fail-closed-environment-guard.md)).
- **Privacy by default:** no chat content in logs, per-user envelope encryption, honest limits on deletion ([ADR 0005](docs/adr/0005-envelope-encryption-not-crypto-shredding.md)).
- **Law as a CI gate:** a legal checklist for Japanese law (APPI, 児童虐待防止法 and more) that fails CI once its 6-monthly review is overdue ([legal review](docs/legal/legal-review.md)).

## Running locally

Requires Node 24 and Docker. pnpm 12 is run through `npx` (corepack can't launch it yet).

```sh
npx pnpm@12.29.0 install
npx pnpm@12.29.0 setup:local     # writes .env.local with local keys, once
docker compose up -d             # Postgres and Valkey, bound to localhost
npx pnpm@12.29.0 jobs migrate    # the database tables (accounts need them)
npx pnpm@12.29.0 dev             # http://localhost:3000
```

If another Postgres or Redis already has 5432 or 6379 (a Homebrew service, say), give Hidamari's other ports in a `.env` file next to `docker-compose.yml`, which Compose reads (and git ignores), and use the same ports in `.env.local`'s `DATABASE_URL` and `REDIS_URL`:

```sh
HIDAMARI_POSTGRES_PORT=55432
HIDAMARI_VALKEY_PORT=56379
```

To run the production image itself instead of `pnpm dev`: `docker compose --profile app up --build` (the same image ECS would run, with your `.env.local` read at start, never baked in).

Without `docker compose`, the chat still runs: rate limits fall back to stricter in-memory counts, with a `rate_limit_store_failure` line at most every few seconds. `test:int` runs the adapters against those containers.

Checks: `test` (unit), `lint`, `lint:architecture` (the dependency rules), `typecheck`, `build`. Without an Anthropic API key, a mock model with scripted replies (including crisis, teen and abuse cases) is used; the chat itself is still being built.

## Infrastructure (designed, never applied)

`infra/terraform/` describes the whole AWS production setup in Tokyo, module by module: network, keys and secrets, Postgres and Valkey, the app on ECS Fargate, CloudFront with WAF, and alarms. CI checks it on every push (format, validate, lint, security scan) but **never applies it**, so it costs nothing and needs no AWS credentials. See [05 §10](docs/05-basic-design.md#10-infrastructure-as-code).

## Stack

Next.js 16 (App Router) · TypeScript 6 (strict) · CSS Modules (no CSS frameworks) · zod 4 · Drizzle + Postgres · Valkey · Anthropic Claude (Sonnet for replies, Haiku for safety classification) · Vitest · Playwright · Terraform (AWS) · GitHub Actions

Pinned deliberately behind the latest: TypeScript 6 and ESLint 9, because `typescript-eslint` and Next's bundled ESLint plugins don't support TypeScript 7 or ESLint 10 yet.
