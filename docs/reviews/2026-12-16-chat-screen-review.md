# Review: the chat screen (2026-12-16)

Two independent adversarial reviews of `feat/chat-screen` before its PR:

- **Review A (code):** the client protocol (signatures, tokens, history), React behaviour, safety paths and accessibility, with a probe test.
- **Review B (people, different model):** a 15-year-old whose father checks her phone, an adult at 3 a.m. back from a 40-minute call, an older person at 200% text, a screen-reader user, an English speaker on a Japanese phone, a flaky train connection, an accidental 「はじめから」; and every line of UI text as someone in distress would read it.

Neither found anything critical. All findings were verified against the code and fixed in one commit, then checked live in a headless browser at 360px, in Japanese, and at 200% text.

| # | Finding | Found by | Resolution |
|---|---|---|---|
| 1 | Quick exit didn't stop a streaming reply, which could save the conversation back before the neutral page loaded; the privacy link added a history entry, so Back could return to Hidamari; `/privacy` had no exit | A, B | Quick exit stops the reply and blocks every save before clearing and leaving; the privacy summary opens as a sheet (no history entry); `/privacy` has the same exit |
| 2 | Esc while cancelling a Japanese IME conversion in Safari (keyCode 229) triggered the quick exit | A, B | One shared `isImeKeyEvent` for Esc and Enter |
| 3 | The quick exit was a bare ×: reads as "close", help only on hover, Esc undiscoverable | B | One line in the welcome notice explains the × and Esc; the button is named 「すぐ閉じる」 for screen readers. **Ruled by the developer:** a plain ×, not a text label (a labelled button felt odd); no confirmation, because one tap is the point |
| 4 | A reload mid-reply paired later replies with the wrong questions, permanently (probe confirmed) | A | On reload an unanswered message returns to the box; leaving the screen stops the reply |
| 5 | Teen mode switching on alone showed the card (the server sent contacts with the mode change) | A | The server sends contacts only when the card should show; the screen shows the card only when there are contacts |
| 6 | The notice said Anthropic keeps messages "up to 30 days", but flagged ones can be kept longer; three sentences in muted text | B | Retention stated honestly; the notice opens with 「陽だまりはAIで、人ではありません。」 in bold |
| 7 | Offline and server errors left no way to a person; some error codes showed meaningless text (e.g. "sign in again" with no sign-in) | B | Those errors offer 「話せる場所」 (phone links work offline); unreachable codes use the general retry line; 「このまま続ける」 and a gentler idle warning (`role="status"`) |
| 8 | An overlong or invisible-only saved reply would fail every later turn | A | History is checked against the server's own message schema; an unusable reply leaves with its question, so pairs never shift |
| 9 | Reading for 30 minutes then reloading wiped the conversation; text typed while waiting was overwritten on failure; a starter tap cleared typed text | A | Activity is saved (throttled); typed text is kept after the unsent text; starters keep the draft |
| 10 | Both sheets shared one title id; the card appearing wasn't announced; identical replies weren't re-announced; focus was lost after start over; the header and composer overflowed or squeezed at 200% text; the card could show gaps for unknown ids | A, B | `useId()` per sheet; the card is announced; repeated replies re-announce; focus returns to the box; header and composer wrap; the card filters before slicing |

**Kept, by decision:** the "support is still here" screen stays until the tab is closed (FR5: someone back from a long call finds their contacts; the quick exit and 「はじめから」 both clear it). **Next:** a "for someone else" section on the card (FR5.1) needs the server to tell the screen which concerns are flagged, not only which contacts; it's the next step rather than widening this PR.
