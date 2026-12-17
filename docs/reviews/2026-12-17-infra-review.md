# Review: the Docker image and the Terraform design (2026-12-17)

The image (`feat/infra`, PR #15) was checked by CI's own scan; the Terraform (`feat/terraform`) had one independent code review, run with the real tools (Terraform 1.17.3, tflint 0.66.0, Trivy 0.77.0), none of which can catch what follows.

## The image, found by CI

| # | Finding | Resolution |
|---|---|---|
| 1 | Trivy: 22 known vulnerabilities in the `tar` bundled with npm, 7 in Alpine packages (busybox, OpenSSL) | The runtime stage removes npm, corepack and yarn (the app never uses them) and applies the Alpine security updates; the smoke test checks none are left |
| 2 | The smoke test's chat request was refused by the Origin check inside the container | It sets `PUBLIC_ORIGIN`, as production always does |

## The Terraform

| # | Finding | Resolution |
|---|---|---|
| 3 | Found while writing the edge: CloudFront replaces 502–504 with the static support page, but the app used 503 for `resting` and 502 for `upstream_unavailable`, so people would lose those messages and their contacts | The API's JSON errors never use 502–504: `resting` is 429, `upstream_unavailable` 500 (the client reads the code, so nothing changes for people) |
| 4 | Applied today it would serve no chat: the guard refuses production until the KMS key provider and the Postgres spend ledger exist, and the secrets start empty | Stated plainly at the top of "Not yet" (05 §10) |
| 5 | The load balancer keeps idle connections 120 s and Node only 5 s, so reused dead connections would be 502s, and CloudFront's outage page mid-conversation | `KEEP_ALIVE_TIMEOUT=125000` for the app |
| 6 | Only the rate rule's block showed the hotlines; the managed rules' blocks were bare 403s; a rate-limited person couldn't open the full contact list | The managed rules count and label; our rules block on the labels with the support page; the rate rule skips `/static-support/*` and `/_next/static/*` |
| 7 | When every task fails its health check, the load balancer fails open to them, so people would get bare 500s instead of the support page | Production builds the app's wiring as it starts (`instrumentation.ts`) and exits when the guard refuses it, so no task registers and CloudFront serves the support page |
| 8 | The origin secret is in the state, and rotating it would cause 403s; an `apply` could roll production back to an old image; Valkey's ACL blocked the client's `INFO`; Postgres would log failing statements; no "everything is down" alarm | Documented, with a second accepted value during a rotation; the deploy job owns the task definition; `+info`; `log_min_error_statement = panic`; an alarm on the load balancer's own 5xx |
| 9 | Doc drift: header forwarding, 5xx vs 502–504, WAF keying, deploy style, the VPC endpoints' cost, the kill switch's variable, a stale 502 | Corrected in 03, 04, 05 and 06 |

**Kept, by decision:** CI tests the amd64 image though production runs on ARM64 (an emulated ARM build would slow CI a lot; the deploy job builds for `linux/arm64`); the Valkey fallback alarm will fire until the app's side of IAM auth exists, which is documented rather than hidden.
