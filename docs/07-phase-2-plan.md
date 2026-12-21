# 07. Phase 2: build plan

Phase 2 adds what needs a database: optional sign-in for adults, memory, next steps with check-ins,
and anonymous feedback. The design is in 01–06 and the ADRs; this is the order it's built in. Each
slice is one pull request with its own review (two for anything touching safety or privacy), merged
when CI is green.

| # | Slice | Delivers | Design |
|---|---|---|---|
| 1a | Database foundation | Drizzle schema and migrations, `jobs/run.ts migrate` in the image, the local-database marking, integration tests against Postgres | 06 §1 |
| 1b | Postgres spend ledger | Leased daily slots (inherit, renew, checkpoint, release on shutdown; 10% of D while the database is unreachable; the support page when no slot is free); `purge-spend-slots` | 06 §8, ADR 0004 |
| 2a | Accounts: server | Sessions (hash stored; 30 days, 7 idle), the test sign-in, the account API (create with consents, view, rename, delete everything with ConsentProofs), sign-out, uuid v7 IDs; `purge-sessions` and `auto-delete-inactive`, run by a scheduler container locally | 03 §5, 04 §6 and §9, 06 §1, ADR 0007 |
| 2b | Accounts: screens | The sign-in entry (never in teen mode); the consent screen (18+, four consents, sends its `locale`, says unused accounts are deleted after a year); the account sheet (`keptUntil`, rename, sign out here or everywhere, delete everything with a fresh sign-in) | FR11, 04 §6 |
| 2c | Scheduler in Terraform | EventBridge Scheduler starting the jobs as one-off ECS tasks | 05 §3 |
| 3 | Real sign-in | LINE, Google and Apple flows with `arctic`: PKCE, `state`, `nonce`, `openid` only, tested against a fake provider | 03 §5, ADR 0007 |
| 4 | Encryption | Local and KMS key providers, per-user data keys, AES-256-GCM with the record ID as associated data | 05 §7, ADR 0005 |
| 5 | Memory | 「覚えていること」: notes API and screen, notes in the prompt, suggestions at wrap-up, refused in teen mode, the E6 filter | 03 §6, FR11 |
| 6 | Next steps | The ちいさな一歩: one open at a time, checked in on at the next visit with four buttons, no guilt; `purge-closed-steps` (90 days) | 03 §7, FR12 |
| 7 | Feedback and counters | Daily aggregates only; `purge-feedback` (2 years) | 03 §8, 02 §D |

**Retention ships with the data.** Each slice that stores something brings the job that deletes it on
time (06 §1), so no promise in the privacy policy is ever unenforced. Push reminders (the `check-ins`
job) stay in phase 3.

**Zero spend.** Nothing is registered or paid for: Apple's developer program costs money, and LINE and
Google need apps registered to real accounts. The three sign-in flows are built and tested against a
fake provider; demos use the test sign-in (`HIDAMARI_DEV_LOGIN=1`), which production refuses at
startup and the database refuses outside a database marked local.
