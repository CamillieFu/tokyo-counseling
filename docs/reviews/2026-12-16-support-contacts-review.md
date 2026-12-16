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
