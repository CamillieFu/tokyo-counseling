# Detailed design review, 13 Dec 2026 (fourth adversarial pass)

Scope: [06](../06-detailed-design.md), checked against 01–05 and the legal checklist. Reviewer: an independent agent given the docs and the owner's constraints, but none of the author's reasoning. Every cited line was checked before reporting; finding 2 was confirmed against the Claude API reference (cached 2026-10-06), which says Sonnet 5.5's server-side fallback retries only `cyber` and `frontier_llm` declines. The owner's ruling: **apply all 15**.

After the fixes, the schema in 06 §1 was run against a throwaway Postgres 14 database, and these behaviours were tested and passed: the `dev`-identity trigger (rejected unless the database is marked `local`), one open step, push check-ins need a time, `avoid` ⇒ `careful`, the spend-slot lease (a restarted task inherits its slot's spend; no slot beyond `T`), and the delete cascade.

| # | Severity | Finding | Ruling | Fixed in |
|---|---|---|---|---|
| 1 | Critical | The per-instance budget reset whenever a task started, so the "worst day = 5%" bound didn't hold; UTC reset allows 10% per rolling 24 h | Accepted: `T` spend slots per UTC day leased from Postgres; restarts inherit spend; no DB → 10% of `D`; rolling bound stated | 06 §1, §8, C7 |
| 2 | Major | Sonnet 5.5's fallback doesn't retry `general_harms`; classifier refusals silently fell back to rules only | Accepted: every refusal (reply or classifier) is a crisis signal; no retry on another model; refusal-rate alarm | 06 §5, §6, C9; 03 §4, A15; 05 §3, §8, B10 |
| 3 | Major | Normalisation broke patterns (katakana, spaces, `kill` → `kil`), missed 「しにたーい」 and slang, and a negative example matched its own positive | Accepted: one normaliser for messages and patterns; kana-vowel-only collapse; long-vowel marks removed; slang added; exclusion rules | 06 §4, C6 |
| 4 | Major | Teachers and parents switched on teen mode via bare school words | Accepted: first-person forms only; third-person negatives; bare words go to the classifier | 06 §4; 01 FR13.1 |
| 5 | Major | "Ongoing" conversations could be minted by scripts or cut real users off; crisis reserve could be drained | Accepted: `startedAt`, `signedReplies`, per-token `iat`; per-conversation share of the reserve | 06 §3, §8 |
| 6 | Major | The check-in job re-sent pushes every 5 minutes | Accepted: `check_in_notified_at`, set in the same transaction | 06 §1, C10 |
| 7 | Major | The production-only DB constraint wasn't fail-closed or drizzle-compatible | Accepted: unconditional trigger, `local` marker set only by the docker-compose init (tested) | 06 §1, C11 |
| 8 | Major | A long assistant reply made the next request fail validation | Accepted: 2,000 chars for user messages; 6,000 for assistant messages | 03 §4; 06 §12 |
| 9 | Major | Per-turn context in the system prompt invalidated the cached history every turn | Accepted: turn context as a mid-conversation system message after the latest user message | 06 §6, §7, C9 |
| 10 | Minor | Signature scope for truncated / partially refused replies undefined | Accepted: signs exactly the sent deltas; truncated or refused replies get none | 06 §3 |
| 11 | Minor | Sorted-set script lost same-millisecond requests, counted rejections, stored per-request timestamps | Accepted: sliding-window counters, check before increment, counts only | 06 §8 |
| 12 | Minor | "Add-only" teen marker contradicted 05's re-confirmation path | Accepted: only re-confirming 18+ clears it | 06 §1, §12; 01 FR13.10; 02 User; 03 §6 |
| 13 | Minor | Keys generated at startup broke signatures and encrypted notes on every restart | Accepted: `pnpm setup:local` writes them once | 06 §10, C12 |
| 14 | Minor | Schema gaps: session purge indexes, double-counted feedback, push without time, shared-phone push endpoint | Accepted (tested where applicable) | 06 §1 |
| 15 | Minor | Test-plan gaps and adapters outside the coverage gate | Accepted: added rows; security-critical adapters gated | 06 §12 |

**Held up under attack:** SQL syntax and cascade; delete-everything transaction; AES-GCM format, IV, AAD, KMS context; harmless stale key cache after delete; Haiku 5.5 settings; Sonnet 5.5 thinking note; classifier input window; memory as tagged data; the identity prompt; the fail-closed config guard.
