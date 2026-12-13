# 0004. A spending ceiling from leased daily budget slots

Status: Accepted (2026-12-13)

## Context
The chat endpoint is public and every reply costs money. Rate limits should only stop inhuman request rates, never someone who talks a lot, so they can't be what bounds spending. A call cap would have to assume every call is the most expensive possible one, which makes it uselessly small. A budget held in each task's memory resets whenever a task starts, so scaling, deploys and crashes would each add a fresh budget.

## Decision
- The monthly AI budget `B` is divided into `T` daily slots, `D = 1.5 × B / 30 / T`, stored in Postgres. A starting task **leases** a slot and inherits what that slot has already spent; spend is counted from each response's actual token usage. Every Anthropic HTTP attempt counts (replies, classifier, wrap-ups, retries).
- As a slot runs low, new conversations slow down first; ongoing and crisis conversations continue; a started reply always finishes. At 100% people see a static page with every verified hotline.
- Outer layers stay: edge rate rules, alarms at 50/80/95%, a runtime kill switch, and the Anthropic console limit.

## Consequences
- The worst UTC day is about 5% of the monthly budget, the worst rolling 24 hours about 10%, whatever else fails.
- Requires Postgres in production (already required for signed-in features).
- One more moving part (lease renewal, `SIGTERM` checkpoint), tested in integration tests.

## Links
[03 §11](../03-api.md#11-limits) · [06 §8](../06-detailed-design.md#8-rate-limits-and-the-spending-ceiling)
