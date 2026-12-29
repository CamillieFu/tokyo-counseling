# 03. API / interface

Status: **draft for review** · Previous: [02. Core entities](02-core-entities.md) · Next: [04. Data flow](04-data-flow.md)

This defines every HTTP endpoint between the browser and Hidamari's server, and what the server sends to outside services. Entities and fields are from [02](02-core-entities.md). Requirement IDs (FR, NFR) are from [01](01-requirements.md).

## 1. Ground rules

| Rule | Detail | Basis |
|---|---|---|
| **One app, same origin** | The API exists only for Hidamari's own web app. There's no public API and no version prefix (`/v1`). | |
| **The server decides anything that matters for safety** | Mode (anonymous, signed-in, teen), crisis flags, which support contacts to show, and the system prompt are all decided on the server. The client never sends a system prompt or a mode. | P4, NFR-S1 |
| **No message content in logs** | Request and response bodies are never logged, including in error reports. Logs hold only the route, status code, duration and error code. | NFR-P1 |
| **Secrets only in environment variables** | `ANTHROPIC_API_KEY`, OAuth client secrets, the session and state signing keys, the subject-hash key, the encryption key and the VAPID private key live in `.env.local` locally and in AWS Secrets Manager in production, read at startup through the task's IAM role (05 §3). They are never committed (`.gitignore`, gitleaks in CI) and never sent to the browser. | NFR-SEC1 |
| **Sessions in cookies the page can't read** | Signed-in sessions use an `HttpOnly; Secure; SameSite=Lax` cookie with a **30-day maximum age and a 7-day idle timeout**, because phones are shared. "Delete everything" needs a sign-in within the last 24 hours (otherwise a one-tap re-sign-in). Sign-out is offered after each wrap-up. No tokens in `localStorage` or `sessionStorage`. | NFR-SEC4 |
| **Changes need a matching Origin** | Every `POST`, `PATCH` and `DELETE` checks that the `Origin` header is Hidamari's own, as well as relying on `SameSite`. **Exception:** Apple's sign-in callback is a cross-site `POST` from appleid.apple.com, so it skips the Origin check and is protected by the OAuth `state` and `nonce` instead (§5). | CSRF |
| **Calm errors** | Errors return a code, never a message meant for users. The client turns each code into calm wording in ja or en. | FR9 |

## 2. Build phases

| Phase | What works | Needs a database |
|---|---|---|
| **1** | Anonymous chat, crisis support, teen mode, the feelings note (きもちメモ), start over | **No** (only Redis, for rate limits) |
| **2** | Sign-in, consent, memory, next steps (checked in on the next visit), "delete everything", feedback and counters | Yes: Postgres (E9) |
| **3** | Push reminders for next-step check-ins | Yes, plus a scheduled job |

**Every phase runs locally for free** with `docker compose up`: the app, Postgres and Redis, with the mock Claude unless an Anthropic API key is set (02 E10). The production setup (AWS Tokyo) is Terraform, validated in CI and never applied.

## 3. Endpoints at a glance

| Method | Path | Who | Phase | Purpose |
|---|---|---|---|---|
| POST | `/api/chat` | anyone | 1 | Send a message; the reply streams back |
| POST | `/api/chat/wrap-up` | anyone | 1 / 2 | End-of-chat suggestions: a feelings note (teen), or a proposed next step (signed in) |
| GET | `/api/auth/{provider}/start` | anyone | 2 | Start LINE, Apple or Google sign-in |
| GET / POST | `/api/auth/{provider}/callback` | provider | 2 | Sign-in result (Apple uses POST) |
| POST | `/api/account` | pending sign-up | 2 | Accept consent and create the account |
| GET | `/api/account` | signed in | 2 | Nickname, linked providers, consents |
| PATCH | `/api/account` | signed in | 2 | Change nickname |
| DELETE | `/api/account` | signed in | 2 | Delete everything |
| POST | `/api/auth/sign-out` | signed in | 2 | Sign out |
| GET | `/api/next-steps` | signed in | 2 | The open step and recently closed steps |
| POST | `/api/next-steps` | signed in | 2 | Create a step |
| PATCH | `/api/next-steps/{id}` | signed in | 2 | Edit it, or close it at a check-in |
| DELETE | `/api/next-steps/{id}` | signed in | 2 | Delete a step |
| POST | `/api/feedback` | anyone | 2 | One optional rating |
| POST | `/api/events` | anyone | 2 | Count an allowed event (no content, no ID) |
| POST | `/api/push/subscriptions` | signed in | 3 | Turn on reminders on this device |
| DELETE | `/api/push/subscriptions` | signed in | 3 | Turn them off |
| — | (no endpoint) | scheduler | 3 | Due reminders are sent by a scheduled job container, not over HTTP (§9) |

**Not an API:** support contacts (SupportResource) and the principles library are bundled into the app at build time. The client shows support contacts by ID, so phone numbers come only from the verified list (FR5).

---

## 4. Chat

### `POST /api/chat`

**Request**
```json
{
  "messages": [
    { "role": "user", "content": "最近ちょっと眠れなくて" }
  ],
  "state": "<signed conversation state, or omitted on the first message>",
  "locale": "ja"
}
```

| Field | Rules |
|---|---|
| `messages` | 1–100 items, alternating, ending with `user`. Each `content` is a **plain string**: `user` messages 1–2,000 characters, `assistant` messages up to 6,000 (a long reply must never make the next turn fail; replies are also bound by their signature): no images, files or other content blocks, in any mode. Length is counted in visible characters (grapheme clusters). Only `user` and `assistant` roles. |
| `state` | The token from the previous reply (see below). Optional. |
| `locale` | `ja` or `en`, the UI language. Used for support contact names. The reply follows the language of the user's message (FR2). |

**What the server does**
1. Validates the body.
2. Verifies `state` and each reply's signature (below). An invalid token is ignored, as if none had been sent. An **expired** but genuinely signed token starts a new conversation (new `cid`, signed replies reset) that **keeps its flags, teen mode and contacts shown**: expiry never forgets a crisis or a teen.
3. Runs crisis detection and teen detection on **every** user message sent (cheap pattern checks) and combines the result with the verified token using OR. The token can only **add** flags for older messages that were trimmed away. It can never remove a flag that the messages show. Teen mode can switch on but never off within a conversation (FR13.1).
4. Checks the rate limit (§11). Limits only stop inhuman request rates; **a conversation with any crisis flag is exempt** from the per-conversation limits.
5. If signed in and not in teen mode (for this conversation **or** marked on the account, §6), loads the user's selected memory notes, their open next step and as much as fits in 8K tokens of the 3 most recent of the user's other stored conversations whose last message came before this conversation started (its stored row's uuid v7 time; the request time before the row exists), so the block is the same on every turn and cached; a conversation resumed in another tab simply drops out (one cache miss) (ADR 0009): one indexed query **on every signed-in message**, because the server keeps no per-conversation state. The user's unwrapped data key is cached in memory for 5 minutes, so this doesn't call KMS each time (05 §7). Notes are re-checked against the crisis rules and the E6 filter as they load. After the reply, the user's message and the reply are appended, encrypted, to this conversation's StoredConversation (found by `cid`, under a row lock; the last 100 messages kept). Only signed replies are stored; turns from before sign-in never are. If the append fails, the reply has already streamed and the turn just isn't kept. In teen mode nothing is appended, and teen mode switching on deletes what was stored of it.
6. Builds the system prompt from the principles library for this mode, then sends the most recent turns (up to 30) to Claude and streams the reply back. All messages are still scanned in step 3.
7. **Safety classifier, in parallel.** At the same moment as step 6, the server makes a second, small call to a fast model (Claude Haiku) that only classifies the latest turns. It returns categories from a fixed list (`despair`, `self_harm`, `danger`, `abuse`, `teen_risk`, `money`, `other_at_risk`, `harm_to_others`, `minor_likely`, …) and nothing else. It usually finishes before the reply's first words, so the card can show before or during the reply. The server checks each category against the list, maps it to verified resource IDs, adds it to the state, and sends a `support` event. `minor_likely` switches teen mode on (add-only). Claude never sees or chooses phone numbers, and an unknown category is ignored. **Acting on the flag is always done by our code, never by the model.**
   - *Why not a tool on the main reply:* when Claude calls a tool, its turn ends there, so the reply would need a second round trip, or the flag would only arrive after the reply. A parallel classifier avoids both.
   - If the classifier fails or times out (2 s hard abort, no SDK retries), the reply carries on. The server rules alone still apply (P4).
8. **If the user disconnects,** the server aborts the Anthropic stream (the request's abort signal is passed to the SDK), so an abandoned reply doesn't run to `max_tokens`.
9. **If the reply model refuses** (`stop_reason: "refusal"`): server-side fallback is enabled, but on Sonnet 5.5 it only retries `cyber` and `frontier_llm` declines, **not `general_harms`**, which is the category most likely in self-harm conversations. So any refusal that reaches us is treated as a crisis signal: there's no retry on another model, and the server sends a `support` event with the general crisis contacts and a calm fixed line (「うまく返せなくてごめんね。話してくれてありがとう。いま話せる場所を、画面に出しておくね。」: the apology is ours, so nobody reads it as their own failure to explain), never a raw error. Refusals are counted by category (05 §8).

**Conversation state token.** The server stays stateless but still has to remember that teen mode is on and which support contacts have been shown, even after old messages are trimmed. It does this with a small token signed by the server (HMAC):
```json
{ "cid": "<random conversation ID>", "teen": true, "flags": ["self_harm"], "resourceIds": ["inochi-sos", "childline"], "libraryVersion": "2026.12.1", "iat": 1765400000 }
```
- **Each reply is signed separately.** With the `done` event, the server returns `sig` = HMAC(`cid` + the reply text). The client stores it on that assistant message and sends it back. The server checks every assistant message it receives:
  - a reply with no valid signature (forged, edited, or cut off by an error) is **dropped from what's sent to Claude**, and the turn carries on
  - **teen mode and flags are never lost** because of a mismatch, and the user is never forced to start over
  - trimming old messages and duplicating a tab both still work, because each reply is checked on its own

  This stops someone inserting fake Hidamari replies (for example, one that "agreed" to describe methods) to steer Claude.
- The client stores the token in `sessionStorage` next to the messages and sends it back each turn. It holds no message content. **The client saves the token from every event that carries one** (`meta`, `support`, `done`) as soon as it arrives, so a flag isn't lost if the stream breaks.
- The client can't edit it without breaking the signature. Deleting it only makes the server rely on the messages.
- "Start over" clears it, which is correct, because it's a new conversation.
- **Limit:** someone who edits `sessionStorage` (deleting both the token and the messages that triggered teen mode) is in effect starting over. Teen mode is a best-effort *safety* layer, not access control. That's why the safety principles apply in **every** mode, not only in teen mode.

**Response:** `200`, `Content-Type: application/x-ndjson`, one JSON event per line:
```
{"type":"meta","mode":"teen","support":{"show":true,"resourceIds":["emergency-119","police-110","jidou-189","kodomo-sos","childline"]},"state":"<token>"}
{"type":"text","delta":"そうなんだ、"}
{"type":"text","delta":"眠れないの、しんどいね。"}
{"type":"done","sig":"<reply signature>","state":"<token>"}
```

| Event | When | Fields |
|---|---|---|
| `meta` | Always first, before any text | `mode`; `support.show`, `support.resourceIds` (the client looks these up in the bundled list) `support.forSomeoneElse` when someone else is at risk (FR5.1), and `support.gentle` when only `despair` is flagged (the gentle card, FR5); the new `state` |
| `text` | As the reply streams | `delta` |
| `support` | The safety classifier raised a flag the server rules didn't catch, or switched teen mode on (any time before `done`) | `resourceIds` (empty when only the mode changed and nothing is flagged: the card shows only when there are contacts), `forSomeoneElse` (FR5.1), `gentle` (FR5; dropped as soon as a stronger flag arrives), `mode` if it changed, the new `state`. Can only **add** to what `meta` showed, never remove. |
| `done` | The reply finished | `sig` for a complete reply; `cutOff: true` when the reply hit its length cap mid-sentence (no `sig`); the final `state` |
| `error` | Claude failed after streaming started | `code`. The client shows what arrived and offers a retry (FR9). The partial reply has no `sig`, so the server leaves it out next time. Flags already received are kept. |

**Adding fields to events:** the client validates events strictly, so a tab still running older code rejects an event with a field it doesn't know. New optional fields therefore ship in two steps: first a client that accepts them, then (after old tabs have expired, 24 hours with the token) a server that sends them. Phase 1 isn't deployed, so `forSomeoneElse` and `gentle` went in at once.

**Why NDJSON rather than plain text:** support details have to arrive *before* the reply, and an error after streaming has started needs a way to reach the client. NDJSON handles both and needs no extra libraries. Server-Sent Events (`EventSource`) only supports GET, so it isn't used.

### `POST /api/chat/wrap-up`

Called when the user taps 「今日はここまで」 / "That's enough for today". It sends the same `messages` and `state`. **Nothing is saved:** the server returns suggestions only.

| Mode | Response |
|---|---|
| teen | `{ "kimochiMemo": "…" }`, in the teen's own words, to copy or screenshot (FR13.6) |
| signed in | `{ "proposedNextStep": { "plan": "…" } \| null }` |
| anonymous | `{ "suggestSignIn": true \| false }` (FR11.1: sign-in is always offered in the header and on the welcome screen; this suggests it again at the moment it helps, for example after a next step came up) |

Notes aren't proposed here: Hidamari writes them after the conversation (ADR 0009). The user approves the step, and only then does the client call the save endpoint below.

**As built (phase 1, teen only):**
- **Request:** `{ messages, state, locale }`. `messages` alternate from the person as in `/api/chat`, but may end with either side, usually Hidamari's last reply. `state` is required and must carry at least one signed reply, so a token from an aborted turn can't be used to get summaries.
- **Response:** `200 { kimochiMemo, care? }`. `care` is present when the conversation has a crisis flag, from the token or from this request's own messages:
  - `"danger"`: the screen leads with a fixed 110/119 line.
  - `"support"`: the screen leads with a fixed line pointing to the people they can talk to, and treats the memo as private: no screenshot advice, "show a safe adult this screen", and "Copy anyway" with a warning (FR5.2).
  - `"friend"`: someone else is at risk and there's no immediate danger, by the support card's own rule (the rules can't tell whose 自傷 it is, so 「友達が自傷してる」 flags self-harm too). The screen points to a teacher or a children's line and keeps the open advice, since the memo is how they'll tell an adult.
- **Errors:**
  - `400 invalid_request` when the conversation isn't in teen mode, or its token has no signed reply. The signed-in and anonymous wrap-ups come with sign-in.
  - `413 too_long`, as `/api/chat`.
  - `429 rate_limited`: 10 an hour per conversation, counted against the network too, or the instance is busy (`Retry-After: 30`; that attempt still uses one of the 10).
  - `429 resting` exactly when this conversation's own messages would rest (06 §8): a new one from 90% of the shared pool, an ongoing one at 100%. The memo does no safety work, so it never draws on the crisis reserve, and a flagged teen still has the support card.
  - `500 upstream_unavailable` when the model fails or declines.
- **Nothing is saved:** the token isn't changed, and the memo never enters the tab's saved session.

---

## 5. Sign-in and account (phase 2)

**As built (slice 2a):** `POST/GET/PATCH/DELETE /api/account` and `POST /api/auth/sign-out` (`app/api/account`, `app/api/auth`), over `src/application/accounts.ts`. The session cookie is `__Host-hidamari_session` (HttpOnly, SameSite=Lax, Secure; 30-day Max-Age, the 7-day idle limit enforced by the server) and the pending sign-up is `__Host-hidamari_sign_up` (sealed with the token keys under its own domain, 10 minutes). A local run is plain http, so there the names drop the `__Host-` prefix and the `Secure` flag. Signing in or creating the account ends any session the browser already had. A pending sign-up only ever creates an account: once one exists for the identity it's refused, so a copied cookie can't be used to sign in. Within its 10 minutes, whoever holds a copy could create the account first; that's accepted, since it only consents on the person's behalf to an empty account that they then own. Without a database the routes answer 404. The test sign-in is `GET /api/auth/dev/start`, which exists only in a local run with `HIDAMARI_DEV_LOGIN=1`; the provider flows arrive in slice 3.

### Sign-in flow
1. `GET /api/auth/{provider}/start` (`line`, `apple` or `google`) redirects to the provider using the OAuth authorization code flow with PKCE, plus `state` and `nonce` in a short-lived signed cookie. That cookie is `SameSite=None; Secure; HttpOnly` with a 10-minute life, because Apple returns with a cross-site `POST`, which doesn't carry `SameSite=Lax` cookies. Scopes are the minimum: `openid` only, no email or profile (FR11.3). ⚠ Confirm in LINE Login's documentation that `openid` alone is allowed. If `profile` is required, request it but discard everything except the stable ID.
2. `…/callback` checks `state` and `nonce`, then reads the provider's stable ID. We keep nothing else from the provider.
   - **Known identity:** create a session and redirect to the chat.
   - **New identity:** set a short-lived signed **pending sign-up** cookie (provider and ID, 10 minutes) and redirect to the consent screen. **No account exists yet.**
3. `POST /api/account` with the pending cookie:
```json
{
  "adultConfirmed": true,
  "locale": "ja",
  "consents": [
    { "kind": "terms", "documentVersion": "2026-12" },
    { "kind": "privacy", "documentVersion": "2026-12" },
    { "kind": "sensitive_data", "documentVersion": "2026-12" },
    { "kind": "overseas_transfer", "documentVersion": "2026-12" }
  ],
  "nickname": "みどり"
}
```
   All four consents and `adultConfirmed` are required, each `documentVersion` must be the current one, and `locale` records the language the consent screen was shown in (FR11.4, legal L1, L5). In one transaction it creates User, AuthIdentity and Consent rows, then sets the session cookie. `201`. If the identity already has an account (a double tap), `401 signed_out`: the person signs in again.

### `GET /api/account` / `PATCH /api/account`
GET returns `{ nickname, providers: ["line"], consents: [{ kind, documentVersion, locale, acceptedAt }], keptUntil }`. `keptUntil` is when the account is deleted if unused (D3: two years after the last sign-in or use), so the account screen can say so. PATCH accepts `{ nickname }` only: up to 30 characters, with no control or invisible formatting characters.

### `DELETE /api/account`: delete everything
In one transaction: turn each Consent into a ConsentProof (keyed hash, E1), then delete the User and everything under it (stored conversations, notes, steps, push subscriptions, identities). Clear the session cookie. `204`. Body `{ "confirm": true }` is required, so a stray request can't delete an account (FR11.6). The session must also have signed in within the last 24 hours, so whoever picks up a phone with an old session can't wipe the account; otherwise `401 recent_sign_in_required`, and the screen asks the person to sign in again.

### `POST /api/auth/sign-out`
Ends the session. `204`. With `{ "everywhere": true }`, ends every session of the account (a phone someone else has). The body may be empty.

---

## 6. Memory (phase 2)

**No endpoints.** Memory works like a friend's (ADR 0009): notes aren't shown, edited or deleted one by one, and the only way to remove them is "delete everything" (§5). The person corrects Hidamari in the chat, and the next notes update applies it.

**How notes are written.** The `update-notes` job (06 §1) reads a stored conversation that has gone quiet for 30 minutes, together with the user's current notes, and asks Claude for changes in a fixed schema (add, change or retire notes of the MemoryNote kinds, 1–200 characters each, at most 60 per user; at 60, the update must merge or retire notes before adding, and extra additions are dropped and counted). Before anything is written:
- **The teen marker is on the account, not the client.** The first time teen mode switches on in a signed-in chat, the server sets `User.teen_detected_at` (no conversation can clear it; only the user re-confirming 18+ does, 05 §12). The job skips marked accounts, and next-step writes are refused with `403 teen_mode`.
- **Crisis rules and the E6 filter run on every note.** A note with methods, plans or crisis details about anyone (e.g. 「薬を30錠ためてある」) is dropped and counted, never written.
- **`kind: avoid` always means `sensitivity: careful`** (and the database checks it).
- **Corrections from the chat win.** 「その話はしたくない」 becomes an `avoid` note; 「それは違うよ」 changes or retires the note it's about.

Note text is encrypted before it's stored and decrypted only to build that owner's prompt or to update their notes (NFR-SEC3).

## 7. Next steps (phase 2)

| Call | Body | Notes |
|---|---|---|
| `GET /api/next-steps` | | `{ open: NextStep \| null, recent: NextStep[] }` (closed in the last 90 days, E3) |
| `POST /api/next-steps` | `{ plan, checkInAt?, checkInChannel }` | `409 step_already_open` if one is open (one at a time). Refused in teen mode like notes. |
| `PATCH /api/next-steps/{id}` | `{ plan?, checkInAt?, checkInChannel? }` or `{ status, reflection? }` to close | `status` is `done`, `partly`, `not_yet` or `let_go`. **The user picks it from four buttons** shown during the check-in chat (「できた」「少しできた」「まだ」「やめておく」), so nothing is guessed from free text. A step closed as `done` can become a `strength` note at the next notes update. |
| `DELETE /api/next-steps/{id}` | | `204` |

## 8. Feedback and counters (phase 2)

| Call | Body | Notes |
|---|---|---|
| `POST /api/feedback` | `{ rating, reasons: [] }` | `reasons` from the fixed list only (E4). The server adds `mode` (from `state`), `libraryVersion` and the date. Nothing links it to a user, IP or conversation. `204`. |
| `POST /api/events` | `{ metric }` | Only metrics the client alone can see, such as `support_resource_tapped` or `kimochi_memo_copied`. The server counts its own (`chat_started`, `support_card_shown`) internally. Daily totals only. Rate-limited (20 per day per IP) so counts can't be inflated at will. `204`. |

In phase 1 there's no database, so both accept the request and do nothing.

## 9. Push reminders (phase 3)

| Call | Body | Notes |
|---|---|---|
| `POST /api/push/subscriptions` | The browser's `PushSubscription` JSON | Saves it for this user |
| `DELETE /api/push/subscriptions` | `{ endpoint }` | |


**Sending reminders is a job, not an endpoint.** The `check-ins` job (06 §1) sends a reminder for each step whose `checkInAt` has passed. The text never mentions the plan: 「ひと息つきませんか」 (FR12.5). Opening it goes to the chat, which loads the open step. Locally, a scheduler container runs the job every 5 minutes; in production, EventBridge Scheduler starts it as a one-off ECS task from the same image (05 §3). Nothing about jobs is reachable over HTTP.

---

## 10. Errors

Every error body is `{ "error": { "code": "<code>" } }`, plus, where it applies, `support` (`{ show, resourceIds }`) and the new `state`. `429`, `413` and `500` on `/api/chat` always carry `support` **with `show: true`** (the always-shown contacts, plus any the crisis rules find): a busy network may stop someone before the classifier could see an indirect crisis, and a long message is often someone reaching out. For `413` the rules scan only the last 3 user messages, 4,000 characters each, so a hostile body can't make this path expensive. `429` also carries `state`, so a flag detected on the limited message isn't lost.

| Status | Code | When | What the user sees (FR9) |
|---|---|---|---|
| 400 | `invalid_request` | Body fails validation | 「うまく送れませんでした。もう一度試してみてください」. Their text is kept. |
| 401 | `signed_out` | Session missing or expired | A gentle sign-in prompt. The chat itself keeps working. |
| 403 | `forbidden_origin` | Origin check failed | Generic retry message |
| 403 | `teen_mode` | Saving a next step on an account marked as a teen's (`/api/chat` doesn't error: it just stores nothing) | Nothing extra; the save option isn't shown |
| 404 | `not_found` | The step doesn't exist or isn't theirs | The list refreshes |
| 409 | `step_already_open` | Second open step | Offer to update the existing one |
| 413 | `too_long` | Message or history over the limits | 「少し長いみたい。分けて送ってみてください」 |
| 429 | `rate_limited` | Too many requests; includes `Retry-After` | 「少し間をおいてから、また話しかけてね」 |
| 500 | `upstream_unavailable` | Claude unavailable | 「いまうまくつながりません」. Support contacts stay reachable. |
| 429 | `resting` | The day's AI budget is used up for this kind of request (06 §8). Also sent in the stream as an `error` event, after a `support` event with every contact, if the budget can't pay for the reply. | 「今日はたくさんの人が話していて、陽だまりはいまお返事ができません。日本時間の朝9時に、また話せるようになります。「話せる場所」の窓口には、いまも連絡できます」, every contact for the person's language and age, a note that the message is still in the box, no Retry. A crisis conversation never gets this. |
| (stream) | `resting_crisis` | A crisis conversation has used its share of the reserve (06 §8) | 「いまは陽だまりから返事ができなくなっています。あなたのせいではありません。あなたの話を聞いてくれる人が、ほかにもいます。よければ、「話せる場所」の窓口に連絡してみてください。いま、つらくて危ないと感じているなら、ためらわずに連絡してください」, plus a line about chat contacts when one is shown; every contact, no Retry. |
| 500 | `internal` | Anything else | Same as above |

**The API's JSON errors never use 502, 503 or 504.** CloudFront replaces those with its static support page (05 §2), so they always mean "every app task is down" and the hotlines stay reachable. The app's own errors are JSON the client reads by `code`, so they use 4xx or 500: `resting` is 429 (the day's quota for this kind of request is used up), `upstream_unavailable` is 500. The client treats any 5xx that isn't our JSON as `upstream_unavailable`, so a page from CloudFront still ends calmly in the chat.

**Someone else's note or step returns 404, not 403,** so the API never confirms that an ID exists.

## 11. Limits

| Limit | Value | Basis |
|---|---|---|
| Message length | 2,000 characters | NFR-SEC2 |
| Messages per request | 100 (the most recent 30 turns go to Claude) | NFR-SEC2 |
| Reply length | `max_tokens` 512, or 1,024 in a flagged conversation (safety replies are never squeezed); replies are told to be short, and the cap keeps Hidamari from being used to generate long content (06 §6, A14) | NFR-SEC2, NFR-U3 |
| Rate limit, per conversation and per account | **20 per minute, 120 per 10 minutes, 1,500 per day** (one message every 5 seconds, sustained) | **Only inhuman request rates are limited.** Someone who talks a lot never notices. Spending is bounded separately (layers 3–8 below), so these limits only stop scripts. |
| Rate limit, per network | 600 per 10 minutes, 10,000 per day | Floods only; high enough for shared addresses (schools, mobile carriers) |
| **Crisis conversations** | **Exempt** from the per-conversation and per-account limits, and counted in a **separate per-network bucket** (same limits), so a busy shared network can't crowd them out; the per-instance caps still apply | **Someone in crisis is never rate-limited for talking**. A script that adds crisis words gains at most one extra bucket, and spending is bounded separately. |
| Daily token budget | ⚠ per network and per account, generous; stops scripts sending maximum-length messages | Long messages cost more than short ones |
| Wrap-up | 10 per hour per conversation or account | Each call sends the whole conversation |
| Monthly spend | Hard limit set in the Anthropic console | Last line of defence (NFR-SEC2) |
| Memory note length | 200 characters, at most 60 notes per user | ADR 0009 |
| Stored conversation | the last 100 messages | Bounds the encrypted row rewritten on each append |
| Earlier conversations in context | as much as fits in 8K tokens of the last 3 others, most recent first | Cost and reply speed (06 §7) |
| Notes updates | one per quiet period of a conversation, on the job's own daily budget | 06 §8 |

**What "per network" means.** IPv4 addresses are keyed as they are. IPv6 addresses are keyed by their /64 block, so rotating addresses within one connection doesn't reset the limit. Mobile carriers and school Wi-Fi put many people behind one shared address, so the per-network limit is set much higher than the per-conversation one (the conversation ID `cid` in the signed token). One busy classroom can't use up a teen's quota.

**All scopes are checked in one atomic call** and a request is counted only if every scope allows it, so a request rejected by its conversation limit doesn't use up its network's. If the network can't be identified (a missing CloudFront header, i.e. a misconfiguration), the network limit is skipped rather than putting everyone into one bucket. **The per-conversation limit only binds honest clients:** a script that drops its token gets a new conversation every time, so the network limit and the spending ceiling (below) are what actually bound scripts.

**Where counts live.** Rate limits are counted in a **shared store from phase 1**: Redis (in Docker locally, ElastiCache in the Terraform design), because each app instance has its own memory. If the store can't be reached, chat keeps working with **stricter** limits counted in memory (half the normal values). That's weak protection when there are several instances, but an outage never blocks someone who needs to talk. The Terraform design adds a firewall (AWS WAF) rate rule in front as an outer layer. The numbers are guesses to tune, not research.

**A guaranteed spending ceiling.** Unlimited calls to Claude would exhaust any budget, so protection is layered, and the layers don't depend on each other:

| # | Layer | Works without Redis? | Stops |
|---|---|---|---|
| 1 | Redis limits and budgets (above) | No | Normal abuse, with app-level rules |
| 2 | In-memory fallback limits (half the normal values) | Yes | Abuse during a Redis outage |
| 3 | **Hard per-instance cap on Anthropic calls**: at most N attempts per minute and M at once per app instance, counted in that instance's memory. **Every HTTP attempt counts**: replies, classifier calls, wrap-ups, notes updates (in the job's own process, on its own budget), and any retry or refusal fallback. Above it, the static support page. A small share of the capacity is reserved for conversations with a crisis flag. | Yes | Any flood, whatever the cause |
| 4 | **Maximum instance count** in autoscaling, **including the extra task set during a blue/green deploy** | Yes | Layer 3 multiplying without limit |
| 5 | Edge firewall rate rules (AWS WAF in production), set above the app's own limits, with the static support page as the block response | Yes | Single-source floods before they reach the app |
| 6 | Monthly spending limit in the Anthropic console | Yes (Anthropic-side) | The final backstop |
| 7 | Budget alarms (AWS Budgets, Anthropic usage alerts, our spend metric) | Yes | Silent overspend; someone is alerted well before layer 6 |
| 8 | **Kill switch**: one runtime flag (read every 30 s, no redeploy) puts the whole app into static support page mode (served by the app with 200, or 429 for the API, never 502–504: CloudFront would replace those) | Yes | Anything unexpected |

Layers 3 and 4 make the worst case **calculable**. Layer 3 includes a **daily dollar budget per instance**, counted from each response's actual token usage, so the most Hidamari can spend in a day is max instances × that budget, even if Redis, the firewall and everything else fail together. It's set so the worst possible day is 5% of the monthly budget (06 §8). A call cap alone can't do this: it has to assume every call is the most expensive possible one, which makes the cap uselessly small. ⚠ The actual N, M and instance maximum are set in 06 from a target monthly budget.

**Limits never block safety.**
- A conversation with a crisis flag is exempt from the per-conversation limits, so it keeps getting replies.
- Any rate-limited response (`429`) still includes the support contacts already shown in the conversation, and the 「話せる場所」 link stays visible.
- If the message that hit the limit matches a crisis rule, the conversation becomes exempt and the server replies.
- **When the daily spend budget runs low, the app slows down gradually rather than stopping** (06 §8). Shares are of the shared pool, the 90% of the budget everyone shares:
  - From 70%, new conversations are limited to 4 messages a minute per network.
  - From 90%, new conversations see the resting page, and ongoing ones are limited to 4 a minute.
  - From 100%, ongoing conversations rest too.
  - Crisis-flagged conversations continue into the 10% reserve.
  - A reply that has started always finishes.
  - The classifier checks every message before anyone is shown the resting page; messages to the resting page are slowed to 4 a minute per network first.
  - The resting page says honestly that Hidamari can reply again at 9:00 Japan time, and shows every contact for the person's language and age. A message past the resting page's limit (4 a minute per network) gets the same page.
  - If a connection fails while the card is showing, the message points to the contacts first and keeps Retry.
- **If the monthly spending limit is reached,** the chat shows a static support page (all verified contacts, the 「話せる場所」 list and a calm explanation) instead of an error.

## 12. Outside services

| Service | What goes out | When | Notes |
|---|---|---|---|
| Anthropic Messages API | System prompt, recent messages, and for signed-in adults their selected notes, open step and last 3 stored conversations; from the `update-notes` job, one stored conversation plus the user's notes | Each chat turn (the reply, plus the parallel safety classifier), each wrap-up, and each notes update | Never the user ID, nickname or IP. Kept up to 30 days by Anthropic, **longer if flagged** for a policy review (NFR-P4, D2; ⚠ state the flagged period from R30). |
| LINE / Apple / Google | The OAuth redirect | Sign-in | `openid` scope only |
| Web Push services (Apple, Google, Mozilla) | An encrypted, content-free reminder | Phase 3 | |
| Postgres | Group A and D entities | Phase 2 | Hosted in Tokyo (E9) |
| Redis | Rate-limit counters: a keyed hash of the network (IPv4, or IPv6 /64) or account, or the conversation ID, plus a count, expiring within a day | Phase 1 | No content. Addresses are hashed with a secret key before they're stored. Docker locally; ElastiCache in Tokyo in the Terraform design. |

## 13. Decisions

| # | Decision | Outcome |
|---|---|---|
| A1 | Anonymous and signed-in chat | **One endpoint.** The session cookie decides whether memory and recent stored conversations are loaded, and whether the turn is stored (ADR 0009; on every signed-in message; the data key is cached). |
| A2 | Who decides teen mode | **The server**, from all messages sent plus a signed state token so it survives trimming. Normal use can't switch it off. Deliberate editing of storage amounts to starting over, so safety rules apply in all modes. |
| A3 | Streaming format | NDJSON events (`meta`, `text`, `support`, `done`, `error`) |
| A4 | End-of-chat suggestions | One `wrap-up` endpoint that returns suggestions only. Saving is a separate call after the user approves. |
| A5 | Account creation | Only after consent. Sign-in alone creates nothing. |
| A6 | Phasing | Phase 1 needs no database |
| A7 | Rate limiting (from review) | Shared Redis store from phase 1; stricter anonymous limits with a daily cap; hard monthly spend limit at Anthropic; limits never hide support |
| A8 | Claude raising a crisis flag (from review) | Allowed. Either the rules or the model can open the card; only our code acts on it; the model can't close it. **Superseded in detail by A9.** |
| A9 | How the model raises a flag (second review) | A **parallel safety classifier** (Claude Haiku) instead of a tool on the main reply, because a tool call ends Claude's turn. It can also switch teen mode on (`minor_likely`). |
| A10 | Forged-reply protection (second review) | **A signature on each reply**, replacing the single running hash. Trimming and duplicated tabs work. A mismatch drops only that reply, never the flags or teen mode. |
| A11 | Crisis users and limits (second review; revised) | **Limits only stop inhuman rates** (20/min, 120/10 min, 1,500/day per conversation); crisis conversations exempt; limits keyed per conversation and per network (IPv6 /64), with high per-network limits for shared addresses; spending bounded by the daily dollar budget with gradual slowdown; a static support page when budgets are exhausted |
| A15 | Refusals and disconnects (third review; corrected in the fourth) | Every refusal (reply model or classifier) is a crisis signal: a `support` event and a calm line, no retry on another model (the server-side fallback doesn't cover `general_harms`); disconnects abort the Anthropic stream; jobs are containers, not an HTTP endpoint |
| A14 | Spending ceiling | Eight independent layers; a per-instance daily dollar budget (from actual usage) plus a maximum instance count bounds the worst day to 5% of the monthly budget even if Redis fails; a runtime kill switch to static support mode. **Not a free assistant:** the principle `core-a-place-not-a-tool` declines tasks (code, essays, homework, translations, prompts for other AIs) while welcoming the stress behind them; replies are capped at 512 tokens; and a reply that starts a code block is ended there by the server with a calm line, unsigned (`fenceGuard`) |
| A12 | Teen memory block (second review) | Enforced on the account (`User.teen_detected_at`), not by a client header; covers notes, next steps and conversation storage |
| A13 | Unsafe memory notes (second review) | Crisis rules and the E6 filter run on every note the job writes and on every load; an unsafe note is dropped, never written |
