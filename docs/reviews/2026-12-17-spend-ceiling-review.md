# Review: the spending ceiling (2026-12-17)

Two independent reviews of `feat/spend-ceiling` before its PR, run three times:

- **Review A (code):** the budget arithmetic, the gate's holds and charging, the use case's slowdown and retries, races, and whether the tests check what they claim.
- **Review B (people, different model):** what someone in crisis, a teen, someone on a shared network, and someone whose crisis is indirect would actually see as the day's budget runs out.

Each finding was confirmed against the code (most with a throwaway test run) and fixed in one commit per round.

**How the first critical bug got past the author:** the slowdown table and the gate's reserve rule each held half of one rule ("who may spend past 90%"), and each was tested only on its own. The fix gave that rule one home (`maySpend`) and added end-to-end promise tests (`src/composition/spend-promises.test.ts`), each checked against deliberately injected bugs.

## First round

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 1 | **Critical:** between 90% and 100%, ongoing conversations got "Can't connect, try again" (and failing retries) instead of 4 a minute: the gate refused everyone but crisis past 90% | A, B | One shared pool (90% of D) that the table and the gate both measure against; a budget refusal is `resting` or `resting_crisis`, never `upstream_unavailable` |
| 2 | **Critical:** past 90% the classifier was refused, so indirect crisis words could never unlock the reserve | A, B | Safety checks have their own share of the reserve, and run before anyone is rested; a crisis they find goes on as crisis-flagged |
| 3 | **Critical:** "ongoing" ignored the 30-minute window (the token's time was refreshed before the check) | A | Priority from the token as it arrived |
| 4 | Spend could overshoot by every call in flight (about 11× D in a test run) | A | Each call holds its worst-case cost while it runs; the real cost settles when it ends |
| 5 | The per-conversation reserve cap was about one reply, was checked before and charged after, and reset with a new conversation ID | A, B | Caps per conversation and per network, against real costs, one reserve reply at a time |
| 6 | The 70% throttle was per conversation, so dropping the token reset it | A | Per network for new conversations |
| 7 | Resting showed only the always-shown contacts; the wording was vague ("for now", "always here"); Retry was offered | B | Every contact for the person's language and age; clearer words; no Retry while resting |
| 8 | Config accepted values that refused everyone but crisis; a stream closed before its first read leaked its slot; later usage counts were ignored; some tests didn't assert what they said | A | Whole-number minimums; released on close; the final delta's counts used; tests tightened |

## Second round

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 9 | A crisis only the classifier catches, refused as an ordinary reply at the pool's edge, got `resting_crisis` | A | Retried once as a crisis reply after the classifier answers |
| 10 | The safety checks' share could be drained (about 600 resting messages) | A, B | A quarter of it per network; messages to the resting page slowed per network before a check |
| 11 | A reply stopped early was charged no output tokens | A | Charged the text it streamed; an unread stream is closed and charged its input |
| 12 | Shared networks (a school, a shelter) were capped together, one reply at a time | B | One at a time per conversation only; caps 30% per conversation, 50% per network |
| 13 | "Today" was wrong for Japan (the reset is 9:00 JST); `resting_crisis` didn't say it wasn't their fault; nothing said the message was kept | B | Reworded; the kept message is mentioned; chat contacts mentioned only when shown |
| 14 | Writing the promise test found the caps, measured against worst-case holds, would refuse every crisis reply at small budgets; and that under load safety checks were refused for concurrency | (tests) | Caps against real costs; checks exempt from the concurrency cap |

## Third round

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 15 | **Regression from round 2:** ordinary turns' safety checks could use up the rate headroom crisis replies need | A | Ordinary checks keep to the ordinary rate share; the minimum attempts a minute is 20, so the crisis share fits a reply and its retry |
| 16 | **Regression from round 2:** many conversations at once on one network could each pass the network cap | A | The network and screening caps also count running calls' holds |
| 17 | A safety check that timed out or failed after being sent was charged $0 | A | Charged its input estimate, except requests rejected before processing |
| 18 | An unknown network put everyone in one bucket of 4 a minute | A | Slowed per conversation; one bucket only for the reserve's network caps; `network_unknown` counted |
| 19 | The crisis retry covered budget refusals only | A | Also when the ordinary reply was refused for being busy |
| 20 | "9 a.m." could read as already past; "new chats" confused someone mid-conversation; a slowed resting message said "pause, then talk again" | B | 「日本時間の朝9時に、また話せるようになります」; past the limit, the same resting page |
| 21 | The English crisis line could imply they said something wrong; no urgent line for someone in danger; Japanese lines joined with a space | B | "This isn't your fault, and you're not alone"; 「いま、つらくて危ないと感じているなら、ためらわずに連絡してください」; no space in Japanese |
| 22 | A promise-test assertion could be swallowed inside a call; small iterator edge cases | A | Violations collected and asserted after each turn; closing can't throw; `throw()` releases too |

## Final check of the third round

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 23 | **Regression from round 3:** with ordinary checks on the ordinary rate share, replies filling the per-minute limit also refused the check, so an indirect crisis got "can't connect" without the card | A | Safety checks count attempts in their own window (a different model, with separate rate limits) |
| 24 | At the local default budget, holds make the network cap about one reserve reply at a time; on an unknown network a new token gets a fresh slowdown | A | Documented (production figures give about seven at once); `network_unknown` is the alarm for the second; comment corrected |

**Kept, by decision:**
- `resting_crisis` as an in-chat message rather than a banner is for the UI pass.
- A tighter hold for long crisis conversations wasn't done: at the production figures a 30-message conversation holds about $0.04 of a $0.42 reserve.
- Sizing assumes the design's production budget (B = $500 a month, T = 6), never actually paid. Per-person allowances come with sign-in.
