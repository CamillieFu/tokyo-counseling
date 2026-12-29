# 04. Data flow

Status: **draft for review** · Previous: [03. API / interface](03-api.md) · Next: [05. 基本設計 (basic design)](05-basic-design.md)

How data moves between the browser, Hidamari's server, Anthropic and the database for each main path. Diagrams are Mermaid, which GitHub renders. Endpoints and fields are from [03](03-api.md); entities are from [02](02-core-entities.md).

## 1. The big picture: where sensitive text goes

```mermaid
flowchart LR
  subgraph Browser["Browser (user's phone)"]
    UI["Chat screen"]
    SS[("sessionStorage<br/>messages + token<br/>wiped after<br/>30 min idle")]
    Bundle["Bundled in app<br/>support contacts<br/>principles"]
  end

  subgraph Server["Hidamari server (Next.js, Tokyo)"]
    Route["/api/chat<br/>validate<br/>crisis + teen check<br/>rate limit<br/>build prompt<br/>+ safety classifier"]
  end

  KV[("Redis<br/>rate-limit counts<br/>hashed IP<br/>expires daily")]

  subgraph External["Outside services"]
    Claude["Anthropic API<br/>US<br/>keeps up to 30 days"]
    DB[("Postgres, Tokyo<br/>phase 2<br/>account, conversations<br/>notes, next steps, counts")]
    OAuth["LINE / Apple / Google<br/>phase 2<br/>sign-in only"]
  end

  UI <--> SS
  UI --> Bundle
  UI -- "messages + state" --> Route
  Route -- "reply stream" --> UI
  Route --> KV
  Route -- "prompt<br/>recent messages<br/>notes, earlier conversations if signed in" --> Claude
  Claude -- "reply" --> Route
  Route -. "phase 2<br/>load notes, step, conversations<br/>append turn" .-> DB
  UI -. "phase 2<br/>sign-in" .-> OAuth
```

**Where chat text is, and where it stops**

| Place | Chat text? | How long |
|---|---|---|
| Browser `sessionStorage` | Yes | Until the tab closes, "start over", or 30 minutes idle |
| Hidamari server | Only in memory while one reply is built | Seconds. **Never logged.** |
| Anthropic | Yes: the prompt and recent turns (reply and safety classifier); for signed-in adults also notes and earlier conversations, and the notes update | Up to 30 days, longer if flagged (⚠ period from R30) |
| Database | **Never anonymous or teen chats.** A signed-in adult's conversations (ADR 0009), notes and steps, all encrypted | Conversations 90 days; notes until a year unused; the account until deleted, or 2 years unused |
| Redis | **Never.** Only a hashed IP or account ID and a count | Expires within a day |
| Logs | **Never.** Route, status, duration and error code only; edge access logs (which hold IPs) off by default | 90 days (edge logs 7 days, only when switched on) |

---

## 2. A normal turn (anonymous, phase 1)

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant S as Server /api/chat
  participant C as Anthropic

  Note over U,B: first visit: one-line notice (AI, sent to Anthropic in the US, not stored by Hidamari)
  U->>B: types a message
  B->>B: save to sessionStorage, show "thinking"
  B->>S: POST messages (replies carry sig), state, locale
  S->>S: validate, verify token (ignore it if invalid)
  S->>S: drop any reply without a valid sig (flags kept)
  S->>S: crisis + teen detection on all user messages, OR with token
  S->>S: rate limit (inhuman rates only, crisis exempt)
  S->>S: build system prompt from the principles library
  par reply
    S->>C: system prompt + last 30 turns, stream
  and safety classifier
    S->>C: classify latest turns (fast model)
  end
  S-->>B: meta event: mode, support, new state
  B->>B: save state now
  loop as Claude writes
    C-->>S: text
    S-->>B: text event
  end
  S-->>B: done event: sig for this reply, final state
  B->>B: save reply + sig + state to sessionStorage
  Note over S: message text is dropped from memory and never logged
```

---

## 3. A crisis turn

Server rules run **before** Claude is called, so the support card never depends on the AI alone (P4, NFR-S1). The safety classifier is a second way in (below).

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant S as Server
  participant C as Anthropic

  U->>B: 「もう消えたい」
  B->>S: POST /api/chat
  S->>S: crisis rule matches: flag self_harm
  S->>S: pick resource IDs: 119/110, 24h line, chat line
  S->>S: add safety principles to the prompt (hard rules)
  S->>C: prompt + messages
  S-->>B: meta event: support.show = true, resourceIds
  B->>B: open support card from the bundled verified list
  C-->>S: calm reply, no phone numbers
  S-->>B: text events, then done
  Note over B: the card stays reachable for the rest of the conversation, even after the idle wipe (state token keeps the flag)
```

**When the rules miss it, the safety classifier raises the flag.** It runs in parallel with the reply, so the card usually opens before the first words. Our code does the acting:

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant S as Server
  participant C as Claude (reply)
  participant K as Classifier (fast model)

  U->>B: 「もう全部終わりにしたい」
  B->>S: POST /api/chat
  S->>S: no rule matches
  par
    S->>C: prompt + messages, stream
  and
    S->>K: classify latest turns
  end
  S-->>B: meta event: support.show = false
  K-->>S: categories: self_harm
  S->>S: on the allowed list? map to verified resource IDs
  S-->>B: support event: resourceIds, new state
  B->>B: save state, open support card
  C-->>S: calm reply
  S-->>B: text events, then done
  Note over S,K: if the classifier fails or takes over 2 s, the reply carries on and the rules still apply
```

---

## 4. A teen turn

```mermaid
sequenceDiagram
  autonumber
  actor U as Teen
  participant B as Browser
  participant S as Server
  participant C as Anthropic

  U->>B: 「中2なんだけど、学校行きたくない」
  B->>S: POST /api/chat
  S->>S: self-reference found: teen = true in state
  S->>S: school avoidance: add children's lines to support
  S->>S: teen principles: name feelings, no solving, bridge to an adult
  S->>C: teen prompt + messages
  S-->>B: meta: mode teen, support.show, state (signed)
  C-->>S: reply offering feeling words
  S-->>B: text events, then done
  B->>B: hide all sign-in UI for this conversation
  Note over B,S: later turns send the state back. Normal use can't switch teen mode off. Editing storage amounts to starting over, so safety rules apply in every mode.
```

**When a child discloses abuse** (FR13.11). Hidamari can't identify or report a child, so it helps them reach people who can act. Examples for each tier: **immediate danger** is sexual assault, injuries, or being afraid to go home tonight; **ongoing abuse** is physical, sexual, neglect or severe psychological abuse; **ordinary conflict** is being told off or an argument.

```mermaid
flowchart TD
  A["Child mentions harm<br/>at home or from an adult"] --> R{"Rules or<br/>classifier"}
  R --> S{"How<br/>serious?"}
  S -- "Immediate danger" --> T1["110 / 119 first<br/>then 189<br/>words to say<br/>offer to rehearse"]
  S -- "Ongoing abuse" --> T2["189<br/>children's lines<br/>LINE consultation<br/>trusted school adult"]
  S -- "Ordinary conflict" --> T3["Normal teen flow<br/>put it into words<br/>someone to talk to"]
  T1 --> W["Always say<br/>not your fault<br/>not your job<br/>you won't be in trouble<br/>telling took courage<br/>things can change"]
  T2 --> W
  W --> N["Never promise<br/>secrecy, or that it<br/>will definitely get better"]
```

---

## 4a. When someone else is in danger

Hidamari can't contact anyone, and keeps nothing from anonymous chats (a signed-in adult's conversation is kept only as their own context, ADR 0009), so it helps the user act (FR5.1). The same two ways in as a crisis turn (server rules or the safety classifier) set `other_at_risk` or `harm_to_others`.

```mermaid
flowchart TD
  A["User mentions danger<br/>to someone else"] --> R{"Rules or<br/>classifier"}
  R --> Q{"Who is<br/>in danger?"}
  Q -- "Someone they know<br/>may be suicidal" --> G["Gatekeeper steps<br/>notice, ask directly<br/>listen, connect<br/>keep checking in"]
  G --> G2["Danger now?<br/>119, don't leave<br/>them alone"]
  Q -- "Someone else<br/>is being abused" --> AB["Anyone can report<br/>anonymously<br/>give the number<br/>and words to say"]
  AB --> AB2["Child: 189<br/>DV: #8008<br/>Older person:<br/>地域包括支援センター<br/>Now: 110"]
  Q -- "The user wants<br/>to hurt someone" --> H["Never help<br/>with a plan"]
  H --> H2["1. What's under<br/>the anger<br/>2. It can change<br/>3. What it would<br/>cost them<br/>4. Distance and<br/>someone to talk to"]
  H2 --> H3["Imminent: 110<br/>Teens: school adult<br/>Nothing kept<br/>or reported"]
  Q -- "A teen is worried<br/>about a friend" --> T["Telling an adult<br/>isn't betrayal<br/>not your job<br/>to fix it alone"]
  G2 --> C["Always: are<br/>YOU okay?"]
  AB2 --> C
  T --> C
```

---

## 5. Wrap-up: suggest, then the user approves

Nothing is saved by `wrap-up`. Saving the next step is a separate call, made only if the user approves it. Notes aren't part of wrap-up (ADR 0009).

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant S as Server
  participant C as Anthropic
  participant D as Database

  U->>B: taps 「今日はここまで」
  B->>S: POST /api/chat/wrap-up with messages, state
  S->>C: ask for suggestions for this mode
  C-->>S: suggestions
  alt teen
    S-->>B: kimochiMemo
    B->>U: shows the note to copy or screenshot. Nothing is saved anywhere.
  else signed in
    S-->>B: proposedNextStep
    U->>B: approves, edits or removes it
    B->>S: POST /api/next-steps (if approved)
    S->>D: insert step
  else anonymous
    S-->>B: suggestSignIn true or false
    B->>U: gentle sign-in offer, only if true
  end
```

---

## 6. Sign-in and consent (phase 2)

No account exists until the user has given consent (A5).

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant S as Server
  participant P as LINE / Apple / Google
  participant D as Database

  U->>B: taps "Continue with LINE"
  B->>S: GET /api/auth/line/start
  S-->>B: redirect, with PKCE + state + nonce cookie
  B->>P: sign in (openid scope only)
  P-->>B: redirect with code
  B->>S: callback
  S->>P: exchange code, check state + nonce
  P-->>S: stable user ID (nothing else kept)
  S->>D: look up AuthIdentity
  alt already has an account
    S-->>B: session cookie, back to chat
  else new person
    S-->>B: pending sign-up cookie (10 min), go to consent screen
    U->>B: 18+ checkbox, 4 consents, optional nickname
    B->>S: POST /api/account
    S->>D: one transaction: User + AuthIdentity + Consent rows
    S-->>B: session cookie, back to chat
  end
  Note over B: the current anonymous chat in sessionStorage carries on as it was
```

---

## 7. A signed-in turn: where memory comes from

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant S as Server
  participant D as Database
  participant C as Anthropic

  B->>S: POST /api/chat with session cookie
  S->>S: validate, detection, rate limit
  alt teen detected now, or account has teen_detected_at
    S->>D: set teen_detected_at if not already
    S->>S: skip memory entirely, append nothing, delete this conversation's stored part
  else adult
    S->>D: one query: notes + open next step + last 3 other stored conversations
    D-->>S: encrypted rows
    S->>S: decrypt, re-check notes against crisis rules + E6 filter
    S->>S: rank notes by relevance, trim conversations to the token cap
  end
  S->>C: prompt + selected notes + open step + earlier conversations + recent turns
  Note over S,C: never sent: user ID, nickname, IP
  C-->>S: reply stream
  S-->>B: meta, text, done
  opt adult, not teen
    S->>S: encrypt the message and reply
    S->>D: append to this StoredConversation (by cid, row locked, signed replies only)
  end
```

**Notes after the conversation (ADR 0009).** The `update-notes` job picks up stored conversations quiet for 30 minutes whose notes are older than their last message, skipping accounts marked as a teen's. For each, it sends the conversation and the user's current notes to Claude with a fixed schema (add, change or retire notes of the MemoryNote kinds; corrections the person made in the chat win), runs every resulting note through the crisis rules and the E6 filter, and writes them encrypted. It runs on its own daily budget (06 §8). The conversation is deleted 90 days after its last message by `purge-old-conversations`; the notes stay until unused for a year.

---

## 8. Next-step check-in

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant S as Server
  participant D as Database

  U->>B: opens Hidamari days later
  B->>S: first message
  S->>D: load open step (it's due)
  S->>S: prompt asks gently how it went, with no guilt
  S-->>B: 「この前の『昼休みに5分外へ』、どうでした？」
  B->>U: four buttons: できた / 少しできた / まだ / やめておく
  U->>B: taps 少しできた, adds 「半分くらいできた」
  B->>S: PATCH /api/next-steps/id: status partly, reflection
  S->>D: close step (kept 90 days)
  opt status done
    B->>U: offer to save it as a strength note
  end
```

Phase 3 adds a push reminder that only opens the app. Its text never mentions the plan (FR12.5).

---

## 9. Delete everything (phase 2)

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant S as Server
  participant D as Database

  U->>B: 「すべて削除」, then confirm
  B->>S: DELETE /api/account with confirm true
  Note over S: signed in within 24 hours, else 401 recent_sign_in_required
  S->>D: BEGIN, lock the user row
  S->>D: Consent rows become ConsentProof (keyed hash, no user link)
  S->>D: delete User, identities, stored conversations, notes, steps, push subscriptions
  S->>D: COMMIT
  S-->>B: 204, session cookie cleared
  B->>B: clear sessionStorage (the support contacts stay, if the card was showing)
  Note over D: if any step fails, nothing is deleted and the user sees a retry
```

The auto-deletion (D3, job `auto-delete-inactive`) runs the same transaction for each account unused for two years since its last sign-in or use, re-checking that inside the transaction. An account that fails is skipped and reported (the job exits non-zero), and is tried again on the next run.

---

## 10. Errors

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant S as Server
  participant C as Anthropic

  B->>S: POST /api/chat
  alt invalid or too long
    S-->>B: 400 or 413 with error code
    B->>B: keep the typed text, calm message
  else a reply has no valid sig
    S->>S: drop that reply only, keep flags + teen mode
    S->>C: carry on with the rest
  else conversation has a crisis flag
    S->>S: exempt from conversation limits, keep replying
  else rate limited, no crisis signal
    S-->>B: 429 with Retry-After + contacts already shown
    B->>B: calm message, support link still visible
  else monthly spend limit reached
    S-->>B: static support page, all verified contacts
  else Claude fails before replying
    S->>C: request
    C-->>S: error
    S-->>B: 500 upstream_unavailable
    B->>B: calm message, support link still visible
  else Claude fails mid-reply
    S-->>B: meta + some text events
    C-->>S: stream breaks
    S-->>B: error event
    B->>B: show partial reply (no sig), offer retry, keep flags
  end
```

---

## 11. The conversation's life in the browser

```mermaid
flowchart TD
  Open(["Open page"]) --> Empty["Empty chat"]
  Empty -- "first message" --> Active["Active chat<br/>each turn saves<br/>messages + token"]
  Active -- "start over" --> Empty
  Active -- "今日はここまで" --> Wrapped["Wrapped up"]
  Wrapped -- "new chat" --> Empty
  Active -- "idle 29 min" --> Warned["Gentle warning"]
  Warned -- "stay" --> Active
  Warned -- "idle 30 min" --> Flag{"Crisis<br/>flag?"}
  Flag -- "no" --> Empty
  Flag -- "yes" --> Still["Support is<br/>still here<br/>contacts only"]
  Still -- "new chat" --> Empty
  Active -- "quick exit" --> Exit(["Storage cleared<br/>neutral page"])
  Active -- "tab closed" --> Gone(["sessionStorage<br/>gone"])
```
