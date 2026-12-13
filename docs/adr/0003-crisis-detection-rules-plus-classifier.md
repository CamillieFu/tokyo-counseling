# 0003. Crisis detection: server rules plus a parallel classifier

Status: Accepted (2026-12-11, revised 2026-12-13)

## Context
Someone at risk must see verified support contacts, whatever the AI does. Keyword rules alone miss indirect Japanese ("楽になりたい"); relying on the model alone would make safety depend on the AI. A tool call on the reply model would end its turn, delaying or breaking the reply.

## Decision
- **Two independent ways to open the support card:** pattern rules that run on the server before the model is called, and a small classifier model called **in parallel** with the reply. Either one can open the card; nothing can close it.
- **The model never chooses a phone number.** It names categories from a fixed list; our code maps them to a hand-verified list.
- **Rules are broad** for crisis categories (a false positive costs little), with exclusion rules for known idioms, and one normaliser shared by messages and patterns. Teen detection is deliberately narrow (first-person only).
- **Every refusal is a crisis signal.** The reply model's server-side fallback doesn't cover the category most likely here (`general_harms`), so any refusal from either model shows the crisis contacts. Nothing retries on another model to get around a safety decision.

## Consequences
- The card shows even if the classifier fails or the model refuses.
- One extra small model call per turn (cost is small; it counts toward the spending ceiling).
- Every pattern ships with must-match and must-not-match examples, tested in CI.

## Links
[01 FR5](../01-requirements.md) · [03 §4](../03-api.md#4-chat) · [06 §4–6](../06-detailed-design.md#4-crisis-rules-patterncrisisrules)
