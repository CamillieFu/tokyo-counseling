# 0007. Own OAuth flows, with consent before any account exists

Status: Accepted (2026-12-11)

## Context
Sign-in (LINE, Google, Apple) is optional and adults-only. Japan's APPI requires explicit consent before obtaining sensitive personal data, and consent for transfer overseas. We want the minimum scope (`openid`) and to store nothing from the provider except its stable ID.

## Decision
Implement the three authorization-code flows ourselves with a small OAuth client library (`arctic`), PKCE, `state` and `nonce`, plus our own sessions. A new identity gets only a short-lived signed "pending sign-up" cookie; **the account is created only after the consent screen**, in one transaction.

## Consequences
- Full control of scopes, data kept and the consent order, which general-purpose auth libraries make awkward.
- More code to own: ID-token verification, session rotation and expiry are ours, and are covered by tests.
- Apple's callback is a cross-site `POST`, so it's exempt from the Origin check and its state cookie uses `SameSite=None`.

## Links
[03 §5](../03-api.md#5-sign-in-and-account-phase-2) · [05 §7](../05-basic-design.md#7-security-design)
