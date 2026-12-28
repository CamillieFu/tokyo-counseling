# 0009. Signed-in conversations are stored, encrypted, as context, and fade instead of expiring at a cliff

Status: Accepted (2026-12-28). Supersedes 02 E8 ("transcripts not stored in v1") and revises E2, E6, E7 and D3.

## Context
Continuity is the point of signing in (FR11.1): people sign in so they don't have to explain themselves again. The earlier design kept only notes the user approved at the wrap-up (E2, E8). Most people just close the tab instead of tapping 「今日はここまで」, so most conversations would leave nothing behind. Being forgotten after you have opened up is a poor experience, and it undercuts next steps, whose check-ins need to know what was said.

Keeping every word forever isn't the answer either. A year of transcripts doesn't fit into one reply's context, it would cost too much to send on every turn, and it's the most sensitive data Hidamari could hold. Human counselors work the same way: they keep notes, not transcripts, and people still feel remembered.

## Decision
- **Signed-in adults:** each conversation is stored, encrypted with the user's data key (ADR 0005), and used as context for later conversations. There's **no history screen**: people can't scroll back, but they're remembered.
- **Never stored:** anonymous chats (NFR-P1), and any conversation in teen mode or on an account marked `teen_detected_at`. If teen mode switches on during a stored conversation, what was stored of it is deleted.
- **Notes are the long-term memory.** After a conversation goes quiet for 30 minutes, Hidamari updates the user's notes from it while the full text still exists. The notes have a fixed shape (the MemoryNote kinds) and may keep a few of the person's own words in quotes. Nobody's crisis details become notes (E6).
- **Memory works like a friend's or a counselor's.** There's no screen of notes, and no way to delete or edit single memories. People correct Hidamari the way they'd correct a person: 「その話はしたくない」 becomes an `avoid` note, never raised unprompted; 「それは違うよ」 makes the next notes update correct it. Memory also fades on its own (below). "Delete everything" stays: that isn't forgetting, it's leaving, and APPI requires it (legal L7).
- **Each signed-in reply gets** the selected notes, the open next step and as much as fits in 8K tokens of the last 3 stored conversations other than the current one, most recent first. The three are the most recent whose last message came before this conversation started, so the block is identical on every turn and cached. Older conversations reach the model only through the notes.
- **Fading, not a cliff:**
  - A stored conversation is deleted **90 days** after its last message. Its notes were written long before then.
  - A note not selected into a prompt for **6 months** is demoted: it's only selected when it fits the current topic closely. A note not selected for **1 year** is deleted. `preference` and `avoid` notes never fade, so a topic someone asked to avoid stays avoided.
  - The account is deleted after **2 years** without signed-in use (was 1 year). Any signed-in visit resets the clock, so a warning can't be shown in the chat. The date is shown on the consent screen and in the account sheet, and, optionally in phase 3, a push reminder could warn 30 days before for people who turned pushes on.

## Consequences
- Hidamari remembers what matters without anyone having to approve anything at the end of a chat.
- More sensitive data is held: up to 90 days of full conversations per user. It's encrypted per user, deleted by "delete everything", and in backups for up to 7 days like everything else (02, ADR 0005).
- Past conversations are sent to Anthropic again as context. The consent screen says so, and the consent documents get a new version when this ships.
- Writing notes costs one model call per conversation. The `update-notes` job runs on its own daily budget `D_notes`, kept in Postgres, sized from traffic, added to the worst-day bound and never touching the crisis reserve (ADR 0004, 06 §8).
- Notes written without approval can be wrong, and nobody can read them to check. Corrections happen in the chat, and the next notes update applies them; wrong notes also fade.
- **An undetected minor's conversations are now stored.** Accounts are 18+ by self-declaration only, so someone under 18 who ticks the box has full conversations kept for up to 90 days, where before only notes they approved were. Teen detection marks the account and stops storage (FR13.10), but detection can miss. Tracked with legal L8 and L12.
- Hidamari now holds information that can be linked to a sign-in ID, including crises and abuse described in a conversation. It still reports nothing and can't contact anyone, but "keeps nothing" is true only for anonymous and teen chats (legal L11, L11a).
- `update-notes` calls Anthropic, so it runs as its own least-privilege task (Anthropic key, KMS, outbound HTTPS); the purge jobs stay without either (05 §3).
- New jobs: `update-notes`, `purge-old-conversations` and `purge-unused-notes` (06 §1).

## Links
[01 FR11](../01-requirements.md) · [02 StoredConversation](../02-core-entities.md) · [03 §6](../03-api.md) · [04 §7](../04-data-flow.md) · [06 §1](../06-detailed-design.md)
