# Review: support contacts, link check and chat contracts (2026-12-16)

Two independent adversarial reviews of `feat/chat-api` before its PR:

- **Review A (code):** read the code against 01/02/03/06, ran every flag × teen × locale combination through `selectResources`, ran the live link check.
- **Review B (people, different model):** walked through the people the card is for (a Japanese adult at 3 a.m., an English speaker in crisis, a 14-year-old hit by a parent with and without teen mode, a DV victim, someone who wants to attack their school, someone worried about a friend, someone in debt, a teen venting) and fetched the source pages.

Both found 119/110 could appear below lines that might be closed. All findings below were verified against the code before fixing; every fix landed in one commit.

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 1 | In English, every English-tagged contact moved to the top, so TELL (often closed at night) and a weekday legal-information line came before 119/110 | A, B | `tier` (emergency → 24h → set hours); within a tier, the most specific match leads. Tests: 119/110 first and tiers in order for every combination |
| 2 | An English speaker at 3 a.m. had no usable hours for TELL, and the 24-hour lines didn't say they were Japanese-only | B | TELL's card says hours change and are often not overnight (its own pages disagree, so no exact hours); the two よりそい entries merged (same number) with "other languages 10:00–22:00, press 2"; Japanese-only marking assigned to the UI (step 4) |
| 3 | Japan Helpline suggested as a 24-hour multilingual line | B | **Not added:** its old domain now belongs to "The World Helpline" and doesn't show the Japan number. Recorded in 06 §11 |
| 4 | English contacts followed the screen language only, not what the person writes | A | `wantsEnglishContacts(locale, latestUserMessage)` |
| 5 | A teen worried about a friend, or at risk themselves, didn't see 189 | A | 189 for a teen with any crisis flag except money (FR13.7) |
| 6 | A child being hit who never states their age got adult DV lines and only one child line | B | 24時間子供SOSダイヤル also on `abuse` and `teen_risk`, without teen mode |
| 7 | A teen venting 「全員消えてほしい」 was shown the police advice line | B | New `adult` trigger: #9110 only for adults, or with `danger` |
| 8 | No line for sexual violence; nothing for consumer debt | B | Added #8891 and よりそい on abuse, 188 on money, each verified on its government page |
| 9 | The link check matched raw HTML, so "189" or an organisation's name passed on almost any page, including a suspension notice | A, B | Visible text only (scripts, styles, comments, furigana removed; alt text and `tel:` numbers kept); specific expected text (「児童相談所虐待対応ダイヤル「189」」, 「緊急通報は「110」番」) |
| 10 | A typo in a phone number could pass CI forever | B | Schema rule: the source's expected text must contain the number, unless `numberCheckedByHand` (only チャイルドライン, listed by a test). The stricter check then found numbers written with a long-vowel mark and in alt text, now handled |
| 11 | The check could flake (US runners, all requests at once) and a red scheduled run notifies nobody | A, B | Hard vs soft failures (soft only warns), 2 requests per host, a GitHub issue on failure outside PRs |
| 12 | One shared verification date made re-checking everything a one-line change | B | A date on every entry; future dates rejected; month arithmetic clamped |
| 13 | One visible character plus 100,000 combining marks passed the 2,000-character limit | A | Raw length cap before counting characters |
| 14 | Length errors couldn't be told apart from other 400s; invisible-only messages passed | A | `too_long` tag + `isTooLongOnly` (→ 413); zero-width characters stripped before the empty check |
| 15 | The "fits in the token" test didn't test the token | A | Signs a worst-case state (every contact, every flag, longest ids) and checks the length and round trip; the signer uses the shared limit |
| 16 | Workflow ran twice per PR and missed toolchain changes | A | Push on `main` only; triggers on `package.json`, the lockfile and the crisis categories |
| 17 | Docs disagreed with code (FR5 `foreign_resident`, example ids) | A | 01, 02, 03, 06 updated |

**Deferred, by decision:** marking lines that are closed *right now* needs the current time on the screen, so it belongs to the chat screen (step 4).

## Second round: re-review of the fixes

Both reviewers re-checked commit `f3f02d8`. Review A confirmed all five of its Major findings and six of eight minors fixed; review B confirmed 119/110 first in every card. Both found new problems, several caused by the fixes themselves (the card now showed too much):

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 18 | A teen only venting (`harm_to_others`) saw the child abuse line third, the same reporting feel just removed with #9110 | B | Dropped teen + `harm_to_others` from 189. **Kept** teen + `other_at_risk` (B suggested dropping it): FR5.1 lists 189 for a teen worried about a friend, who may be hurt at home. Ruled by the developer |
| 19 | Teen + abuse showed 13 contacts, including lines for violence between adult partners | B | #8008 and the DV相談＋ chat are adults only; DV相談＋'s phone line stays for everyone (it also takes dating violence) |
| 20 | An adult DV victim saw children's lines unexplained | B | 24時間子供SOSダイヤル notes it is for children under 18; 189 stays (adults call it to report abuse of a child) |
| 21 | よりそい counted as an English line at 3 a.m., though its other-language service runs 10:00–22:00 | A, B | Removed its `english` clause; it still shows for every crisis flag, with its hours. The screen (step 4) will say when no English line is open |
| 22 | "www", "ok" or one romaji word switched on English contacts | A, B | At least two Latin words and no Japanese script |
| 23 | A domain that no longer exists was a soft failure, so it only warned, forever | A | DNS lookup failures (`ENOTFOUND`) are hard; on the weekly run, unreachable sites also open the issue, so a site that always blocks the runner can't go unchecked unseen (B) |
| 24 | An error while reading a slow page's body crashed the whole run and lost every result | A | Body read inside the error handling (soft failure); each link guarded so a checker bug fails that link only |
| 25 | `<rt>` with attributes, single-quoted `alt`, and an out-of-range entity (which threw) | A | All handled; チャイルドライン chat now checks 「チャットができる人」 |
| 26 | The raw length cap rejected 2,000 family emoji | A | 16 code units per visible character |
| 27 | Ids up to 50 × 32 characters passed the schemas but overflowed the token | A | One shared limit (30 ids × 32 characters) for the list, the token and the events; the test signs the true worst case |

**Not changed, by decision:** text hidden with CSS still counts (the check can't render styles; specific expected text is the protection); scheduled workflows pausing after 60 days applies only to public repos (note for when the repo goes public); every entry carries the same date because all were checked that day; "also takes calls about someone else" isn't added to いのちの電話 because their site doesn't say so; Korean or Thai writers don't get the English contacts because the app supports Japanese and English only (FR2).
