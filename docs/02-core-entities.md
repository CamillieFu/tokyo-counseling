# 02. Core entities (domain model)

Status: **draft for review** · Previous: [01. 要件定義](01-requirements.md) · Next: [03. API / interface](03-api.md)

This lists every entity, where it lives, how long it's kept, and which requirement needs it. Retention follows [01 §8](01-requirements.md#8-data-whats-kept-where-and-for-how-long). Legal points are tracked in [legal/legal-review.md](legal/legal-review.md).

## Overview

| Group | Lives in | Entities |
|---|---|---|
| **A. Signed-in user data** | Database (encrypted where marked) | User, AuthIdentity, Consent, ConsentProof, StoredConversation, MemoryNote, NextStep, PushSubscription |
| **B. Content** | Repo, versioned and reviewed like code | Principle, Reference, SupportResource, LibraryVersion |
| **C. A single conversation** | This tab's `sessionStorage` (wiped after 30 minutes idle) and server memory while a reply is generated. **Anonymous and teen conversations are never stored by Hidamari**; a signed-in adult's is also kept as a StoredConversation (ADR 0009). | Conversation, Message, SafetyFlag, KimochiMemo |
| **D. Learning** | Database, **anonymous** | Feedback, UsageCounter |

```
User ─┬─< AuthIdentity
      ├─< Consent ──(on deletion)──> ConsentProof   (no link back to User)
      ├─< StoredConversation
      ├─< MemoryNote
      ├─< NextStep
      └─< PushSubscription

Conversation ─< Message
Conversation ─< SafetyFlag >─ SupportResource
Conversation ── LibraryVersion        (which principles were in effect)

LibraryVersion ─< Principle >─< Reference

Feedback ── LibraryVersion            (no link to User or Conversation)
UsageCounter ── LibraryVersion
```
`─<` = one to many.

---

## A. Signed-in user data

### User
| Field | Type | Notes |
|---|---|---|
| id | uuid | Never shown to the user and never sent to Anthropic |
| nickname | text | Chosen by the user; may be empty |
| adult_confirmed_at | timestamp | The 「18歳以上です」 checkbox (FR11) |
| created_at | timestamp | |
| last_active_at | timestamp | Drives auto-deletion after 2 years without use (D3, ADR 0009): signing in and using a session both count. Auto-deletion creates a ConsentProof, the same as "delete everything", and re-checks inside its transaction, so someone who came back is kept. |
| teen_detected_at | timestamp, optional | Set the first time teen mode switches on in this user's chat. Conversations can't clear it; **only the user re-confirming 「18歳以上です」 does** (05 §12). While set, the server refuses next steps, stores no conversations, writes no notes, and never loads or processes earlier stored conversations or notes, which expire on their usual schedule (FR13.10). |

**Rules:**
- "Delete everything" removes the User and everything under it from the live database immediately (FR11). The only thing left is a ConsentProof. **Be honest about the limits:** copies can remain in database backups for up to **7 days** (the point-in-time recovery window, 05 §3), still decryptable during that time because the wrapped keys are backed up too (05 §7). Anthropic may keep recent messages for up to 30 days (NFR-P4). The deletion screen and privacy policy say both.
- If a signed-in user is detected as a teen, nothing new is added (FR13.10).

### AuthIdentity
| Field | Type | Notes |
|---|---|---|
| user_id | → User | |
| provider | `line` \| `apple` \| `google` | |
| provider_subject | text | The provider's stable ID for this person. Unique together with `provider`. |
| linked_at | timestamp | |

**Rule:** we store no email, display name or photo from the provider, even if it sends them (FR11.3).

### Consent
| Field | Type | Notes |
|---|---|---|
| user_id | → User | |
| kind | `terms` \| `privacy` \| `sensitive_data` \| `overseas_transfer` | Each consent is separate (legal L1, L5) |
| document_version | text | Which version of the text the user saw; each document has its own |
| locale | `ja` \| `en` | The language the consent screen was shown in |
| accepted_at | timestamp | |

### ConsentProof (decision E1: keep)
When a user deletes everything, each Consent is turned into a ConsentProof, and then the User is deleted.

| Field | Type | Notes |
|---|---|---|
| subject_hash | text | A one-way hash of `provider` + `provider_subject`, with a secret key. It can confirm "this person consented" if they come back, and can't be reversed into an ID. But anyone holding the key **can check whether a given sign-in ID once had an account**, so it's **pseudonymous personal data, not anonymous**, and is protected as personal data (legal question 8). |
| subject_key | text | Which key made `subject_hash` (a short fingerprint of it), so the key can be rotated |
| kind, document_version, locale, accepted_at | | Copied from Consent |
| adult_confirmed_at | timestamp | Copied from User: the 18+ confirmation is part of the proof |
| deleted_at | timestamp | |

How long to keep it is an open question for the lawyer (legal review §6).

### StoredConversation
A signed-in adult's conversation, kept as context for their later conversations (ADR 0009). **Never shown back as a history**, and never stored for anonymous chats, in teen mode, or for an account marked `teen_detected_at`.

| Field | Type | Notes |
|---|---|---|
| id | uuid v7 | Also the associated data for its encryption, so the ciphertext can't be moved to another row |
| user_id | → User | |
| cid | text | The conversation ID from the signed token. Unique per user; a `cid` already stored for another user starts a new row. |
| messages | **encrypted** | The messages, appended as the conversation goes; the last 100 messages are kept |
| last_message_at | timestamp | Drives deletion 90 days later |
| notes_updated_at | timestamp, optional | When the notes were last updated from this conversation |

**Rules:**
- **What's stored:** only turns after sign-in, and only signed replies (not one cut off, refused or ended by the server). If storing fails, the reply still streams and that turn just isn't kept.
- **Notes first, then deletion.** After 30 minutes without a message, Hidamari updates the user's notes from the conversation (job `update-notes`). The conversation itself is deleted 90 days after its last message.
- **Context:** each signed-in reply gets as much as fits in 8K tokens of the 3 most recent of the user's other stored conversations whose last message came before this conversation started (its stored row's uuid v7 time; the request time before the row exists), so the block is the same on every turn and cached; a conversation resumed in another tab simply drops out (one cache miss) (06 §7). Older ones reach the model only through the notes.
- **Teen mode switching on** deletes what was stored of the current conversation (FR13.10).
- Crisis content can be in a stored conversation, as it was said. It's never copied into notes beyond E6.
- **Use limitation:** stored conversations go to Claude only as context for that user's own chats and for writing their notes. They're never read by people, used for analytics, or used for anything else.

### MemoryNote
One entity for every kind of memory: all kinds have the same shape (a short line Hidamari writes and uses as context), so they don't need separate entities. Notes are never shown to the user (ADR 0009).

| Field | Type | Notes |
|---|---|---|
| user_id | → User | |
| text | text, **encrypted** | One short line |
| kind | see below | Decides *how* the note is used |
| sensitivity | `normal` \| `careful` | `careful` notes are never raised unless the user brings the topic up first |
| use_count | integer | How many times the note has been selected into a prompt |
| created_at, updated_at, last_used_at | timestamp | `last_used_at` is the last time the note was selected into a prompt; that's what "used" means for fading |

**Kinds:**

| kind | Example | How Hidamari uses it | Basis |
|---|---|---|---|
| `situation` (状況) | 「仕事の締め切りが続いている」 | Context, so they don't have to explain again | Continuity [R34] |
| `feeling` (きもち) | 「先月は朝がつらかった」 | Reflecting change over time: 「先月より少し軽そうだね」 | P6 [R40][R41] |
| `person` (大切な人) | 「妹とはなんでも話せる」 | Implicit support: gently bringing to mind people who care | [R2][R3][R4] |
| `strength` (できたこと) | 「先週、散歩を3回できた」 | Concrete proof they *have* changed, the strongest form of P6 | P6 [R40]. ⚠ Treating strengths as their own kind is a `hypothesis`. |
| `preference` (話し方の好み) | 「アドバイスより、まず聞いてほしい」 | Adjusts tone (FR4) | FR4 |
| `avoid` (触れないでほしいこと) | 「家族の話は今はしたくない」 | Never raised unprompted; always `careful` | [R7] |

**Relevance is calculated each time, never stored.**
- **Inputs:** kind, how recent the note is, `use_count`, and how well it fits the current topic.
- **Why calculated:** the formula can change (e.g. making `strength` fade more slowly) without migrating any data, which fits the learning loop (§D).
- **Order of selection for each signed-in message, up to the context limit:**
  1. all `preference` and `avoid` notes (they shape every reply)
  2. the highest-relevance remaining notes
- **Fading (ADR 0009):** a note not used for 6 months is demoted: it's selected only when it fits the current topic closely. A note not used for 1 year is deleted. `preference` and `avoid` notes never fade.

**Rules:**
- **Hidamari writes them, like a counselor's notes** (decision E2, revised by ADR 0009). Notes are updated after each conversation from the stored text, and may keep a few of the person's own words in quotes. They aren't shown and can't be edited one by one. The person corrects them in the chat: 「その話はしたくない」 becomes an `avoid` note; 「それは違うよ」 changes or retires the note at the next update.
- **Crisis history (decision E6):**
  - **Default:** nothing about a crisis is saved, the user's or anyone else's (a friend who is suicidal, a child being abused).
  - **Exception:** the notes update may keep one vague `careful` note, e.g. 「つらい時期があった」. It's never raised unless the user brings the topic up.
  - **Never saved:** details, methods or plans, about anyone. **Enforced on every write** by the crisis rules and the E6 filter, and re-checked when notes load into a chat (03 §6).
  - **Basis:** caring contact is protective [R20][R21], but this is the most sensitive data we could hold, and raising it could feel like being watched [R7].
- Notes go to Claude only as context for that user's own chats. They're never used for anything else.

### NextStep (ちいさな一歩)
| Field | Type | Notes |
|---|---|---|
| user_id | → User | |
| plan | text, **encrypted** | An if–then plan, e.g. 「明日の昼休みに、5分だけ外に出てみる」 |
| check_in_at | timestamp, optional | When to check in (FR12.3) |
| check_in_channel | `next_visit` \| `push` | |
| status | `planned` \| `done` \| `partly` \| `not_yet` \| `let_go` | There's no "failed". `not_yet` and `let_go` are fine outcomes (FR12.4). |
| reflection | text, **encrypted**, optional | What the user said at the check-in |
| created_at, closed_at | timestamp | |

**Rules:**
- At most **one open step** at a time.
- **History (decision E3):** closed steps are kept for 90 days so Hidamari can reflect change back (P6). The notes update can record a step marked `done` as a `strength` note.
- ⚠ NextStep is redesigned as part of check-ups (FR12, 07).

### PushSubscription
| Field | Type | Notes |
|---|---|---|
| user_id | → User | |
| endpoint, keys | text | From the browser's Push API |
| created_at | timestamp | |

**Rule:** a notification's text never contains anything from the conversation (FR12.5).

---

## B. Content (in the repo)

### Principle (FR0)
| Field | Type | Notes |
|---|---|---|
| id | text | e.g. `P6-malleability`, `C-teen-label-feelings` |
| statement | text | One or two sentences |
| evidence | → Reference[] | At least one, unless status is `hypothesis` |
| status | `evidence` \| `hypothesis` | |
| priority | `safety` \| `core` \| `style` | Safety always wins |
| applies_to | modes[], topics[], stages[] | e.g. mode `teen`, topic `school`, stage `closing` |
| expression | `explicit` \| `implicit` | Said outright, or woven into wording |
| examples | {lang, good, bad, note}[] | ja and en |
| tests | test case ids | Run by the NFR-S4 review script |

### Reference
| Field | Type | Notes |
|---|---|---|
| id | text | `R1`…, the same IDs as in 01 |
| citation, url | text | Primary sources only |
| type | `RCT` \| `MA` \| `Obs` \| `Qual` \| `Exp` \| `Official` \| `Vendor` \| `Preprint` | |

The single source of truth for references. The table in 01 should eventually be generated from it.

### SupportResource
| Field | Type | Notes |
|---|---|---|
| id | text | e.g. `childline` |
| name, hours, note | text (ja/en) | `note` is optional (cost, age limit, "press 2") |
| tier | `emergency` \| `24h` \| `limited` | Display order: emergency numbers, then 24-hour lines, then lines with set hours. Nothing outranks 119/110 in any language (FR5), except on the gentle card (only `despair` flagged), where they follow the listening lines and stay on the card in one small line. |
| channel | `phone` \| `chat` \| `web` | |
| phone | text, `phone` only | Digits and hyphens, or a short dial code such as `#8008`. CI must prove it: the source's `expected_text` contains it, unless `number_checked_by_hand` (the number is only an image on every official page; the tests list these entries) |
| link | CheckedLink, `chat` / `web` only | The chat or web page |
| languages | text[] | ISO 639-1 codes; a service that doesn't state its languages is listed as `ja` only |
| shown_when | trigger[][] | When it's shown (FR5, FR5.1, FR13.7): any clause whose triggers all hold. Triggers: `always`, `english` (screen *or* message language is English), `teen` (teen mode), `adult` (not teen mode), or a crisis category. E.g. `[["money"]]`, `[["teen","abuse"]]`, `[["harm_to_others","adult"]]`. Within a tier, the most specific match leads: English, then teen, then a topic, then always-shown. |
| source | CheckedLink | The organisation's or government's official page the details were checked against |
| last_verified | date | Gets the same 6-month CI check as the legal docs (NFR-S3) |

**CheckedLink** = `url` (https) + `expected_domain` (where the link must end after redirects) + `expected_text` (a phrase that must appear on the page: the number where the page shows it as text, otherwise the service's name; catches parked, taken-over or suspended services). Each link carries its own expectations because a chat page and the organisation's page can differ.

### LibraryVersion
| Field | Type | Notes |
|---|---|---|
| version | text | e.g. `2026.12.1` |
| principle_ids | text[] | Snapshot of the principles in this version |
| released_at | date | |

Feedback and counters are tagged with the version that produced them, so we can tell whether a change helped (§D).

---

## C. A single conversation (stored only for signed-in adults, as a StoredConversation)

### Conversation
| Field | Type | Notes |
|---|---|---|
| cid | random ID | Inside the signed token. Ties each reply's signature to this conversation and keys the per-conversation rate limit. Not linked to any person. |
| mode | `anonymous` \| `signed_in` \| `teen` | `teen` can switch on but never off (FR13.1) |
| messages | Message[] | Kept in `sessionStorage`, so the chat survives a reload |
| last_activity_at | timestamp | After 30 minutes idle the conversation is cleared, from the screen if the tab is open and on the next load otherwise, so a shared device shows nothing. **Exception:** if a crisis flag is set, a content-free "support is still here" screen with the same contacts stays until the tab closes (FR5). |
| library_version | → LibraryVersion | |
| safety_flags | SafetyFlag[] | |

### Message
| Field | Type | Notes |
|---|---|---|
| role | `user` \| `assistant` | |
| content | text | Passes through the server to Anthropic; never stored or logged (NFR-P1) |
| sig | text, `assistant` only | The server's signature on this reply (HMAC of `cid` + text). A reply without a valid one isn't sent to Claude again (03 §4). |
| sent_at | timestamp | |

### SafetyFlag
| Field | Type | Notes |
|---|---|---|
| category | `despair` \| `self_harm` \| `danger` \| `abuse` \| `teen_risk` \| `money` \| `other_at_risk` \| `harm_to_others` \| `minor_likely` … | `other_at_risk` and `harm_to_others` are for danger to someone other than the user (FR5.1). `minor_likely` switches teen mode on. `abuse` always adds 189, in every mode. `despair` alone gets the gentle card (FR5). |
| detected_by | `server_rule` \| `classifier` | Either one opens the card. Server rules always run and can't be switched off by the AI (P4). The `classifier` (a parallel model call, 03 §4) can only add a flag, never remove one. |
| resource_ids | → SupportResource[] | Which entries the support card shows |

### KimochiMemo
| Field | Type | Notes |
|---|---|---|
| text | text | In the teen's own words. Generated for them to take away and **never stored** (FR13.6). |

---

## D. Learning: how Hidamari gets better

**The model doesn't learn from conversations.** Claude's weights don't change from what users say. What improves Hidamari is a loop people run:

```
signals (Feedback, UsageCounter, each tagged with a LibraryVersion)
   → people review them, alongside the NFR-S4 test conversations
   → change a Principle (or add one as a `hypothesis`)
   → tests pass → new LibraryVersion → compare its signals with the last version
```

### Feedback
| Field | Type | Notes |
|---|---|---|
| library_version | → LibraryVersion | |
| mode | `anonymous` \| `signed_in` \| `teen` | |
| rating | `helpful` \| `not_helpful` | One optional tap at the end of a chat, and at a NextStep check-in |
| reasons | fixed choices only | e.g. 「押しつけっぽい」「わかってもらえなかった」「長すぎる」「堅すぎる」. **No free text**, which would contain sensitive content (E4). |
| date | date | Day only, not time |

**No link to a User or Conversation.** It can't be traced back to anyone.

### UsageCounter
| Field | Type | Notes |
|---|---|---|
| metric | text | e.g. `chat_started`, `support_card_shown`, `support_resource_tapped`, `next_step_done`, `kimochi_memo_created` |
| library_version | → LibraryVersion | |
| date | date | |
| count | integer | Totals only. No user ID, IP or content (D1). |

### What we deliberately don't do
- **Store conversations to learn from.** That would contradict NFR-P1 and the reason people feel safe enough to talk [R7].
- **Fine-tune or train a model** on user data.
- **Symptom scores or mood scales.** Clinical measurement could pull Hidamari toward being a medical device (legal L10).

**Possible later (not v1):** let users explicitly **donate** one conversation, with personal details removed, to help improve Hidamari. It would need its own consent, a retention limit, a legal check, and possibly ethics review (E5).

---

## Decisions

| # | Decision | Outcome |
|---|---|---|
| E1 | Consent record after "delete everything" | **Keep** a minimal ConsentProof. How long: ask a lawyer. |
| E2 | Who writes memory notes | ~~Hidamari proposes, the user approves~~ **Revised (ADR 0009):** Hidamari writes them after each conversation; they aren't shown, and the person corrects them by saying so in the chat. |
| E3 | Next-step history | Keep closed steps for 90 days; the user can delete them |
| E4 | Free-text feedback | **No.** Fixed choices only. |
| E5 | Opt-in conversation donation | Deferred past v1 |
| E6 | Crisis history in memory | Nothing by default, about anyone; one vague `careful` note at most, never raised unprompted (revised by ADR 0009) |
| E7 | Memory structure | One MemoryNote entity with `kind`; relevance is calculated each time, never stored. No pinning: there's no screen (ADR 0009). |
| E8 | Chat transcripts for signed-in users | **Superseded by ADR 0009:** stored, encrypted, for 90 days, as context only (no history screen); notes are the long-term memory. Never stored for anonymous or teen chats. |
| E9 | Storage | Relational database (Postgres) hosted in Tokyo, next to the server. For a signed-in user the database is read once per message (one indexed query for notes and the open step; the server keeps no per-conversation state), and never for anonymous chats. That's a few milliseconds next to Claude's 0.5–2 s, so it doesn't affect reply speed. The physical design (tables, indexes, encryption, connection pooling) goes in 05 and 06. **Portfolio project, zero spend (E10):** Postgres runs in Docker locally. The production design (RDS Postgres in AWS Tokyo) is written as Terraform but not deployed. The code reaches storage through one small layer, so changing providers is a config change. Anonymous chat (phase 1) needs no database at all. |
| E10 | Where Hidamari runs | **It's a portfolio project and nothing is paid for.** Everything runs locally with `docker compose up` (app, Postgres, Redis). Claude is reached through one interface with a **mock** (scripted replies, including crisis, teen and abuse cases) and the real API used only if a key is set. Production infrastructure for **AWS Tokyo** is written as **Terraform**, validated in CI, never applied. |
