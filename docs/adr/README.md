# Architecture decision records

Short records of the decisions that shape Hidamari's architecture: what was decided, why, and what it costs. The full reasoning lives in the design docs ([05](../05-basic-design.md), [06](../06-detailed-design.md)); each design was attacked in an adversarial review before being accepted ([review logs](../reviews/)).

| # | Decision | Status |
|---|---|---|
| [0001](0001-modular-monolith.md) | A modular monolith in one package, not microservices or a multi-package monorepo | Accepted |
| [0002](0002-ecs-fargate-over-lambda.md) | ECS Fargate over Lambda for the web app | Accepted |
| [0003](0003-crisis-detection-rules-plus-classifier.md) | Crisis detection: server rules plus a parallel classifier; nothing can close a flag | Accepted |
| [0004](0004-spending-ceiling-with-leased-slots.md) | A spending ceiling from daily budget slots leased in Postgres | Accepted |
| [0005](0005-envelope-encryption-not-crypto-shredding.md) | Envelope encryption per user, stated honestly as not crypto-shredding | Accepted |
| [0006](0006-ndjson-streaming.md) | NDJSON event streaming over Server-Sent Events | Accepted |
| [0007](0007-own-oauth-flows-consent-first.md) | Own OAuth flows with consent before any account exists | Accepted |
| [0008](0008-fail-closed-environment-guard.md) | A fail-closed environment guard, backed by a database trigger | Accepted |
| [0009](0009-signed-in-conversations-stored-as-context.md) | Signed-in conversations stored, encrypted, as context; notes as long-term memory; fading retention | Accepted |

Format: context, decision, consequences, links. New decisions get the next number; a reversed decision is marked **Superseded by NNNN**, never deleted.
