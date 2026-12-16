# Review: POST /api/chat (2026-12-16)

Two independent adversarial reviews of `feat/chat-endpoint` before its PR:

- **Review A (code):** read the use case, route and adapters against 03 §4/§10/§11 and 06 §3/§5/§8, and confirmed three findings with probe tests.
- **Review B (people, different model):** traced journeys through the code: an indirect first message, crisis after a long gap, a lost token, a duplicated tab, a refusal, a mid-reply failure, a shared school network, an English speaker on a Japanese screen; and read the wording as someone in distress would.

Neither found anything critical. All findings were verified against the code; every fix landed in one commit.

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 1 | A classifier-only card waited for the reply's next chunk (probe: 1.5 s); if the reply stalled, it never arrived | A, B | The reply and the classifier are raced: the `support` event goes out the moment the classifier answers, even before the first word |
| 2 | The reply isn't crisis-aware when only the classifier spots the crisis | B | **Ruled by the developer: no delay.** The card appears as soon as the classifier answers; real Claude reads the message itself and the safety principles apply in every mode, so replies stay fast |
| 3 | An expired token (24 h) silently dropped classifier-only flags and teen mode | B | `renewConversation`: a new conversation that keeps flags, teen mode and contacts shown. A lost token is a limit of the stateless design: documented, and tested that the rules rebuild the card and teen mode from the messages |
| 4 | Errors before the stream (413, 429, 500) carried no support; 429 lost the flag found on that message | B | 413 runs the crisis rules over the text that arrived; 413 and 500 carry support; 429 carries support and `state`; a failing rate-limit store lets the request through |
| 5 | A busy shared network could block someone in crisis; a missing network header put everyone into one bucket | B | Crisis conversations use a separate network bucket (same limits); an unidentifiable network skips the network limit |
| 6 | Dropping unsigned replies merged up to 100,000 characters into one message, bypassing the 30-message window (probe confirmed) | A | Window first, then drop and join: at most 15 user messages can be joined |
| 7 | `Retry-After` was too short (often 1 s while the real wait was longer) | A | Solves for one more request fitting, including after the rollover; a test retries at exactly `Retry-After` and succeeds (with a float tolerance found while testing) |
| 8 | A request rejected by its conversation limit still used a network slot | A | One atomic call checks every scope and counts in none if any rejects |
| 9 | Cancelling didn't abort a model stuck mid-chunk; errors outside the model were reported as `upstream_unavailable`; a classifier throwing synchronously crashed the stream; a configuration error bypassed the JSON error body | A | Cancel aborts the model's signal; only the model call maps to `upstream_unavailable`; the classifier call is wrapped; `getRoot` errors return the calm body |
| 10 | A blank `PUBLIC_ORIGIN` blocked every request; production didn't require it | A, B | Blank means unset; production refuses to start without it |
| 11 | The refusal line had no subject, so a teen could read 「うまく言葉にできなかった」 as their own failure; "here" was ambiguous | B | 「うまく返せなくてごめんね。…画面に出しておくね。」 / "…on your screen." (03 updated) |
| 12 | Mock replies: the teen reply presumed trauma; 「すぐ話せる」 overpromised; the support label followed the reply language, not the screen | B | Neutral teen reply; 「話を聞いてくれる」; the model is told the screen language and names the label as shown |
| 13 | Language flipped on "yes"; a cut-off reply had no marker | B | The last 3 user messages decide the language; `done` carries `cutOff: true` |

**Deferred:** a metric for classifier failures and refusals arrives with observability (05 §8).

## Second round: re-review of the fixes

Both reviewers re-checked commit `a06f743`. Review A confirmed 7 of its 8 findings resolved (the eighth, m2, was a documentation point); review B confirmed the journeys resolved except those inherent to a stateless design (a lost token, a duplicated tab), and judged the "no delay" ruling safe on condition of a real-model check before launch. New findings, verified and fixed in one commit:

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 14 | The 413 path ran the crisis rules over up to 2 MB with no rate limit: about 1.1 s of CPU per request (probe), enough to stall the server | A | Scans only the last 3 user messages, 4,000 characters each (a test bounds the time) |
| 15 | On a saturated network, an indirect crisis got a 429 with no card (the classifier never ran) | B | Every 429, 413 and 500 shows the card (`show: true`) |
| 16 | A failing counter store removed every limit; the spec says to fall back to halved in-memory limits | A | `consumeWithFallback`: the shared store, else this process's memory at half the limits, else allow |
| 17 | A model that ignores its abort, or stalls mid-reply, hung the turn | A, B | Each wait on the model also ends on abort or after 30 s without a chunk (`upstream_unavailable`) |
| 18 | A throwing `iterator.return()` turned a finished reply into `internal` | A | Closing the stream is bounded and its errors ignored |
| 19 | A malformed `PUBLIC_ORIGIN` (trailing slash, path) would 403 every production request | B | Checked at startup |
| 20 | Mock wording: the teen reply still presumed an event; "I'm reading every word" could sound like surveillance; an English reply on a Japanese screen named a label the reader may not read | B | 「もう少し聞かせて」, 「そうなんだね」/"I see", and 「話せる場所」 (“Talk to someone”) |
| 21 | 03 §11 overstated the per-conversation limit (a script without a token gets a new conversation each time) | A | Documented: only the network limit and the spending ceiling bound scripts |

**Kept, by decision:** the separate crisis network bucket (a script adding crisis words gets one extra bucket; genuine crisis traffic per network is tiny and spending is capped separately). **Deferred:** repeated refusals (the real adapter and prompt), a metric for unidentified networks and classifier failures (observability). **Launch gate:** a real-model check of indirect first messages, the condition attached to the "no delay" ruling (06 §10).
