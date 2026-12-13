# 0005. Envelope encryption per user, not crypto-shredding

Status: Accepted (2026-12-11)

## Context
Memory notes and next steps are sensitive personal data (要配慮個人情報 under Japan's APPI). An earlier draft claimed that deleting a user's key made their backed-up data unreadable ("crypto-shredding"). Review showed the wrapped keys live in the same database, so a backup or point-in-time restore contains both.

## Decision
- Each user has a data key wrapped by AWS KMS; fields are encrypted with AES-256-GCM, with associated data naming the table, column and row, so ciphertext can't be moved between rows.
- **We state the limit honestly:** deleted data stays decryptable in backups for up to the 7-day recovery window, and the deletion screen says so.
- True crypto-shredding (keys in a store that isn't backed up) is recorded as a funded option, at the cost of losing keys in a disaster.

## Consequences
- A stolen database dump is useless without KMS access, which is logged.
- Unwrapped keys are cached in memory for 5 minutes so signed-in chats don't call KMS on every message.

## Links
[05 §7](../05-basic-design.md#7-security-design) · [06 §2](../06-detailed-design.md#2-encryption-format)
