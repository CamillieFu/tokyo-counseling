# Review: the Claude adapter and the principles library (2026-12-16)

Two independent reviews of `feat/claude-adapter` before its PR:

- **Review A (code):** request shapes against the installed SDK's own types, the streaming parse, stop-reason safety, classifier robustness, injection, caching, key handling.
- **Review B (people, different model):** the generated system prompt and turn context read as the people it serves would experience the replies: an adult at 3 a.m., a teen hit at home, a teen venting, someone worried about a friend, an English speaker on a Japanese screen, someone who just wants to chat.

All findings were verified against the code and fixed in one commit.

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 1 | **Critical:** adults being abused had no guidance (the only abuse principle was teen-only), so the model would improvise and might name 189 to someone hurt by a partner | B | `safety-abuse`, every mode: believe them, not their fault, never push them to confront or tell that person, point to the support button; 189 only for a child, 110 for danger |
| 2 | **Critical:** venting and real threats got the same four-step guidance, so a venting teen would hear about consequences; 110 for imminent harm was missing | B | Split: `safety-venting` (reflect the hurt, ask what happened, no alarm) and `safety-harm-to-others` (intent, plan or target: the full order, 110 if imminent); the turn context says "read which" |
| 3 | Crisis replies: "ask directly if it helps" competed with "fine to ask none"; nothing said to keep talking; "today" at 3 a.m. | B | Under a self-harm flag the one question is whether they're safe right now, overriding "ask none"; the button is in addition to the reply, never instead; "now or soon"; say what you can do with what you can't |
| 4 | `other_at_risk` guidance presumed whose crisis it is; the someone-else steps were a five-step list | B | "May be about the other person, about them, or both: listen first"; fewer steps; a polite check on the helper for adults, casual for teens |
| 5 | Every conversation was nudged toward feelings and help-seeking, even plain chat | B | `core-everyday`: be a good conversation partner; pointing outward applies when distress or loneliness shows |
| 6 | Teen: the きもちメモ was missing; the abuse guidance had no safety question and packed every phrase into one reply; 「怒られることはない」 could be untrue; "a relative" could be the abuser | B | `teen-note` (no screenshot advice when home is the problem); one safety question first; phrases spread across replies; 「責められることはないよ」; "a relative outside the home if home is the problem" |
| 7 | "You don't remember past conversations" contradicted signed-in memory; the English reply could name a label not on the screen; adult examples were casual | B | Memory principles per mode; the exact on-screen label, glossed in English; 119/110/189 explained; polite adult examples |
| 8 | Classifier: recall only for three categories; `minor_likely` triggered on bare school words and university students; thin hard cases | B | Recall for six categories; `minor_likely` needs a first-person school-age cue (university, adult learners and work excluded); past attempts, fiction, adult exaggeration, and "just kidding" doesn't clear a flag |
| 9 | A rejected classifier request (a 400 on a setting) looked exactly like a timeout, every turn, with nothing counted; nothing had checked the settings against the live API, and the doc said the types "confirm" them | A | A `Metrics` port counts failures by kind and status and refusals by category, with no content; `pnpm claude:smoke` checks the settings against the real API; the doc says the types "accept" |
| 10 | A stalled reply was never cancelled at Anthropic; the stream call had no timeout | A | The use case aborts the reply's request whenever the turn ends; a 60 s timeout; the classifier keeps its own signal so a late answer still adds the card (caught while fixing: aborting it with the stream would have lost cards) |
| 11 | Production would start with an uncapped Anthropic client once the other blockers were fixed | A | `spendCeiling` in the environment guard: production refuses until GatedAnthropic exists |
| 12 | Messages were sent as strings except the latest (possibly breaking the cached prefix); the SDK reads `ANTHROPIC_BASE_URL` from the environment; the "no numbers" test missed full-width digits, domains and service names, and only checked one prompt; some tests claimed more than they checked; the docs said fallbacks were enabled and messages were tag-wrapped | A | Every message as text blocks; an explicit base URL; the contacts test covers all three prompts with full-width digits, domains and service names; tightened tests (exact options, a mid-stream error, real block starts, no network at startup); docs corrected |

## Second round: re-review of the fixes

Review A confirmed all nine code findings resolved (two with small follow-ups); review B confirmed 14 of 16 prompt findings resolved and 2 partly. Nothing critical. New findings, fixed in one commit:

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 13 | Seven principles ask a question, with no order: a teen flagged for self-harm and abuse got two "ask first" rules | B | The safety header says one question per reply, in order: immediate danger, thoughts of suicide, safety at home, anything else |
| 14 | "Help them send a short message" clashed with never suggesting something an abuser could find | B | Nothing in writing if someone at home may see their phone: help them remember the words instead |
| 15 | 「話しても、あなたが責められることはないよ」 is a promise an abuser can break; the teen abuse rule packed about seven directives; "first ask" could ignore what they'd already said | B | 「助けてくれる大人は、あなたを責めたりしないよ」 (true); split into danger, ongoing and words rules; one warm line first, the safety question only if they haven't said, the script adapted to what they told you |
| 16 | "Read which" (venting or intent) had no default | B | If in doubt, or a weapon, place or time is named, treat it as intent |
| 17 | The adult version of the "can't come to you" line was casual; 「高校のとき」 could flag an adult as a minor | B | Polite adult and casual teen versions; only a current grade counts |
| 18 | Classifier timeouts were counted as aborts (our 2 s deadline fires before the SDK's timer), so a slow-classifier alert would never fire | A | `failureKind` reads the deadline's reason; tested on the real path (an abort with a `TimeoutError` reason) |
| 19 | A rejected reply setting showed the person a calm error but counted nothing | A | `reply_failure` by kind and status; not counted when the person left |
| 20 | The 60 s timeout's comment overstated it; the no-contacts test missed full-width domains and case; a tag could overwrite the metric's name | A | Comment corrected; text normalised before every check, more service names; tags written before name and time |

**Kept, by decision:** an adult venting 「上司殺したい」 sees the police advice line (#9110) on the card, as FR5.1 lists; the reply itself stays gentle. A softer card for adults who are only venting is noted for the UI pass.
