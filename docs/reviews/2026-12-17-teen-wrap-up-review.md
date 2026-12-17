# Review: the teen wrap-up, きもちメモ (2026-12-17)

Two independent reviews of `feat/teen-wrap-up`, run twice:

- **Review A (code):** the endpoint, tokens and spending, the adapter's retries, fitting the memo, the refactors, and the screen.
- **Review B (teens, different model):** the prompt and every word on the memo screen, read as a teen would: one hurt at home, one thinking about self-harm, one worried about a friend.

## First round

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 1 | **Critical:** after a disclosure of immediate danger, the wrap-up was offered as a calm close, and the memo screen never pointed to 110/119/189 | B | A fixed line we wrote (not the model) comes first for every flagged teen, with a button to the contacts: 110/119 for `danger` |
| 2 | **Critical:** "keep it private" covered only abuse or danger, and Copy was still offered under it | B | Private advice for every teen flagged about themselves; Copy becomes "Copy anyway" with a warning |
| 3 | A flagged wrap-up spent the crisis reserve, and the teen tokens for it cost almost nothing | A | Never crisis priority; the memo rests when its conversation would |
| 4 | A token with no signed reply got a model summary of any text | A | A signed reply is required |
| 5 | Nothing on the server backs the prompt's "never include" list | A | Documented as a gap: no reliable cheap check for names or methods; memo cases go into the NFR-S4 safety script |
| 6 | The prompt could resize feelings, seeded 「消えたい」, and left friend-at-risk and abuse cases open; the first line came last | B | Feelings kept their size; who they'll tell and the first line first; a friend at risk said plainly; an adult's actions in the teen's phrasing |
| 7 | "Paste it next time" for everyone; "Hidamari doesn't keep it" overclaimed | B | The open advice only for unflagged teens; "doesn't save this note" |
| 8 | Busy gate refusals shown as failures; a cut-off answer retried; the mock cut by code points; flags from the token only; 400 for too-long; the memo not announced | A | 429 for busy; no retry at `max_tokens`; `fitMemo` in core for both; this request's own words merged in; 413; announced |

## Second round

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 9 | A teen worried about a friend was told to keep the memo to themselves, though it's how they'll tell an adult | B | A `friend` care: points to a teacher or a children's line, and keeps the open advice; the private advice now says "show a safe adult this screen" |
| 10 | The danger line didn't say what 110 and 119 are; a failed memo left a flagged teen without the help line; the button showed for a conversation whose only reply was an unsigned refusal | B | 「110（警察）か119（救急）」; "Talk to someone" under a failure when the card is showing; the button needs a signed reply |
| 11 | "Rests with everyone" was true only at 100%: the wrap-up ignored the conversation's own priority | A | New or ongoing from the token, exactly as its messages would rest |
| 12 | Opening the contacts from the memo relied on the sheets' order on the page for focus; the live region read the whole sheet; the `care` type was defined three times | A | Opened after the memo sheet closes; only the pointer and the memo are announced; one type, derived from the contract |

**Kept, by decision:**
- The button stays available in a crisis, with help first, rather than hidden: the memo can be what a teen hands to an adult.
- The contacts sheet isn't changed for the memo: 110 and 119 are always there, and the turn with the teen's words already flagged the card.
