# Review: the "for someone else" card (2026-12-16)

One adversarial review (code and wording, from the side of a worried friend) of `feat/for-someone-else`, with the crisis rules run on sample messages.

| # | Finding | Resolution |
|---|---|---|
| 1 | The `other-at-risk` rule fires on any relationship word plus any crisis word, so the helper's lead 「大切な人のことが心配なんだね」 reached people who are themselves at risk: 「彼女と別れて死にたい」, 「もう消えたい。友達もいない」, 「彼氏に殴られて死にたい」; once set it stayed for the conversation | **The lead never presumes whose crisis it is:** 「あなたのことでも、まわりの大切な人のことでも、ここで相談できるよ。…」, right for the worried friend, the heartbroken person and the abused person alike, so a misfire costs nothing. Immediate danger keeps the direct card. *Rejected:* teaching the rules to detect the subject: fragile, and a wrong guess hurts someone in crisis |
| 2 | A test claimed "a helper who turns out to be at risk is spoken to directly" but fed an event the server never sends | Replaced by tests through the real rules with the reviewer's messages, and a test that the lead speaks to both people |
| 3 | An error response (413/500), which doesn't carry the field, flipped the lead back | Only the reply stream changes the field; error responses leave it, with a test |
| 4 | Clients validate events strictly, so a tab running older code would reject the new field (deploy skew) | Documented in 03 §4: new optional fields ship client-first, then server |
