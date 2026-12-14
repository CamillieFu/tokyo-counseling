# Basic design review, 11 Dec 2026 (third adversarial pass)

Scope: [05](../05-basic-design.md), checked against 01–04, 06 and the legal checklist. Reviewer: an independent agent given the docs and the owner's constraints, but none of the author's reasoning. Every cited line was checked before reporting; the model-API claims in finding 4 were checked against the Claude API reference (cached 2026-10-06). The owner's ruling: **apply all 15**.

| # | Severity | Finding | Ruling | Fixed in |
|---|---|---|---|---|
| 1 | Critical | WAF managed rules (`SizeRestrictions_BODY`, 8 KB) would block chats after a few turns; WAF rate rules would override the crisis budget and hide contacts | Accepted: body rules count-only on `/api/chat*`; rate rules above app limits; custom block page = static support page | 05 §2, §3, §10 |
| 2 | Critical | Crypto-shredding claim false: wrapped keys are backed up with the data | Accepted: claim removed; 7-day backup window stated; true shredding noted as a funded option | 05 §3, §7, B4; 06 §2; 02 User |
| 3 | Critical | "Same image everywhere" contradicted the production-build guard (`next build` sets `NODE_ENV=production`) | Accepted: one image; runtime `HIDAMARI_ENV`, fail-closed; DB constraint rejects the `dev` provider in production | 05 §1, §5, §7, B3, B5; 06 §1, §10, §12 |
| 4 | Major | Classifier would 400 on every call (temperature on Haiku 5.5); thinking and retries would break the latency budget; refusals unhandled | Accepted: classifier without temperature, effort low, thinking off, structured output, no retries, 2 s abort; reply at effort low with server-side refusal fallback; refusal → support event | 05 §3, §5, B10; 03 §4; 06 §5, §6, C9 |
| 5 | Major | EventBridge Scheduler can't call HTTPS; the internal endpoint would be public | Accepted: Scheduler → ECS RunTask; no job endpoint (⚠ confirm Scheduler targets when writing the module) | 05 §2, §3, §6, §10, B9; 03 §3, §9; 06 §1 |
| 6 | Major | Log allowlist covered only our logger; edge logs held IPs; OTel added client addresses | Accepted: stdout/console and uncaught errors filtered; edge logs off by default; OTel attributes removed; sentinel test covers throws | 05 §3, §8; 04 §1 |
| 7 | Major | ALB bypassable; `X-Forwarded-For` spoofable; `Origin` not forwarded | Accepted: CloudFront-only ALB + secret header; IP from `CloudFront-Viewer-Address`; headers forwarded; `/api/*` uncached | 05 §2, §7, §10 |
| 8 | Major | Support contacts vanished when the origin was down; kill switch needed a redeploy | Accepted: S3 static support page via CloudFront error responses; kill switch via AppConfig | 05 §2, §3, §5; 03 §11 |
| 9 | Major | Spending ceiling missed wrap-ups, retries, deploy task sets and abandoned streams | Accepted, and revised: every attempt counts; disconnect aborts; deploy sets in `T`; **per-instance daily dollar budget** (a call-only cap computed with real prices was unusably small) | 03 §4, §11, A14, A15; 05 §5, §8; 06 §8, §9, C7 |
| 10 | Minor | RDS/ElastiCache passwords would land in Terraform state; 03 said "host's environment settings" | Accepted: `manage_master_user_password`, IAM auth; 03 says Secrets Manager | 03 §1; 05 §3, §10 |
| 11 | Minor | AWS Budgets can't see Anthropic spend | Accepted: our own spend metric from `usage` (⚠ confirm console notifications) | 05 §8 |
| 12 | Minor | Memory is loaded every signed-in turn, contradicting "once per chat"; KMS per turn | Accepted: docs corrected; 5-minute key cache | 02 E9; 03 §4, A1; 05 §7; 06 §2 |
| 13 | Minor | Small contradictions (min tasks, OAuth fallback, log retention, `dev` provider) | Accepted | 05 §1, §2; 04 §1; 06 §1 |
| 14 | Minor | Compression and caching on the stream unverified; CSP nonces force dynamic rendering | Accepted: compression off for `/api/chat`, `no-store, no-transform`, streaming test (⚠ verify Next.js behaviour) | 05 §2, §7, §11 |
| 15 | Minor | No S3 gateway endpoint; Valkey is AWS's default | Accepted: S3 endpoint; Valkey | 05 §2, §3, §10 |

**Held up under attack:** Fargate over Lambda; NDJSON over SSE; ports and adapters; `arctic` over Auth.js; session design; CSRF design; AES-GCM with AAD; envelope encryption against a stolen dump; the per-instance-cap idea; CSS Modules with a strict CSP; credential-free CI jobs; the model IDs.

**New open items (⚠ in the docs):** confirm EventBridge Scheduler targets; confirm Next.js compression vs streaming; confirm Anthropic console spend notifications; measure Japanese token ratio and per-task concurrency; check that the origin header stays out of Terraform state; re-check prices at setup.
