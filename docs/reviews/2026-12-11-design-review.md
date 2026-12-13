# Design review, 11 Dec 2026 (second adversarial pass)

Scope: [01](../01-requirements.md), [02](../02-core-entities.md), [03](../03-api.md), [04](../04-data-flow.md), [legal](../legal/legal-review.md). Reviewer: an independent agent given the docs and no prior conclusions; every cited line was checked before reporting. The owner's ruling: **accept all 15** ("Làm đi — tất cả").

| # | Severity | Finding | Ruling | Fixed in |
|---|---|---|---|---|
| 1 | Critical | Rate limits could silence a person mid-crisis; the exemption checked only the message that hit the limit; per-IP keys penalise shared mobile and school addresses | Accepted | 01 FR5, NFR-SEC2; 03 §4 step 4, §11, A11; 04 §10 |
| 2 | Critical | The 30-minute idle wipe erased the support card, flags and teen mode | Accepted | 01 FR5 (persistence), §8; 02 Conversation; 04 §11 |
| 3 | Major | No protection for a user whose abuser checks their phone; "nothing stays on the device" was false | Accepted | 01 FR5.2 (new), FR13.6; legal L12 |
| 4 | Major | A tool call ends Claude's turn, so the drawn flag flow couldn't work; check-in status was guessed from free text | Accepted: parallel safety classifier; four status buttons | 01 FR5, NFR-S1; 02 SafetyFlag; 03 §4 step 7, §7, A9; 04 §2, §3, §8 |
| 5 | Major | `replyHash` broke on trimming, duplicated tabs and retries, and its only recovery wiped safety state | Accepted: a signature per reply; a mismatch drops only that reply | 02 Conversation, Message; 03 §4, A10; 04 §2, §10 |
| 6 | Major | Teen and child detection was pattern-only; abuse resources depended on it | Accepted: `minor_likely`; 189 on any abuse flag | 01 §4, FR5, FR13.1; 02 SafetyFlag |
| 7 | Major | The teen memory block relied on an optional client header and on a single conversation | Accepted: `User.teen_detected_at` | 01 FR13.10; 02 User; 03 §6, A12; 04 §7 |
| 8 | Major | Hand-written or edited notes could store methods; `avoid` rule skipped on PATCH | Accepted: checks on every write and load; `422 unsafe_note` | 02 MemoryNote; 03 §6, §10, A13; 04 §7 |
| 9 | Major | Signed-in sessions had no lifetime on shared phones | Accepted: 30-day max, 7-day idle, recent sign-in for 覚えていること | 01 NFR-SEC3, §8; 03 §1 |
| 10 | Major | Anonymous users (teens included) sent text overseas with no notice | Accepted: notice before the first message; L1a and L5 gate the public phase 1 launch | 01 FR3, NFR-P3; legal L1a, L5 |
| 11 | Major | The no-reporting decision rested on an open legal item; "keeps nothing" ignored Anthropic's flagged retention | Accepted: marked provisional; retention disclosed | 01 FR5.1, NFR-P1, NFR-P4; 03 §12; legal L11a |
| 12 | Major | English speakers in crisis got Japanese-only lines | Accepted | 01 FR5 |
| 13 | Major | Cost attacks (IPv6 rotation, Redis exhaustion, spend cap) could take the service down; event counts could be inflated | Accepted | 01 NFR-SEC2; 03 §8, §11; 04 §10 |
| 14 | Minor | Retention tables disagreed between docs; ConsentProof called anonymous | Accepted | 01 §8; 02 User, ConsentProof; legal §6 Q8 |
| 15 | Major | Apple's cross-site POST callback would fail the Origin check and lose `SameSite=Lax` cookies | Accepted | 03 §1, §5 |

**Areas the reviewer attacked that held up:** phone numbers can't be injected; server-side safety decisions; fake replies can't be inserted; no content in logs; secrets handling; consent before account creation; anonymous feedback design; candour about backups, retention and weak evidence.

**New open items from this review (⚠ in the docs):** Anthropic's flagged-message retention period (R30); a primary source on quick-exit use in DV services; how a wrongly marked adult clears `teen_detected_at` (05); how long anonymous feedback is kept (05).
