# 0006. NDJSON event streaming

Status: Accepted (2026-12-11)

## Context
Support contacts must reach the browser **before** the reply text, a safety flag can arrive in the middle of a reply, and an error after streaming has started needs a way to reach the client. The chat request is a `POST` with the conversation in its body.

## Decision
Stream the reply as newline-delimited JSON events: `meta` (always first: mode, support contacts, signed token), `text`, `support` (a flag raised mid-reply), `done` (the reply's signature and final token), and `error`.

## Consequences
- Plain text streaming can't carry the safety metadata or a late error; Server-Sent Events (`EventSource`) only supports `GET`.
- No extra libraries: `fetch` plus a line reader on the client.
- The streaming path is configured end to end (no caching or compression on `/api/chat`), with an integration test that streams with compression on.

## Links
[03 §4](../03-api.md#4-chat) · [05 §2](../05-basic-design.md#2-architecture)
