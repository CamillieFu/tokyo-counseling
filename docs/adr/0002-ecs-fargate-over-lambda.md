# 0002. ECS Fargate over Lambda

Status: Accepted (2026-12-11)

## Context
Replies stream for several seconds while a safety classifier runs alongside them. Signed-in turns read memory from Postgres. The design is production-first, but nothing is deployed, so the infrastructure is Terraform validated in CI.

## Decision
Run the Next.js standalone server in containers on ECS Fargate (2+ tasks in 2 Tokyo availability zones), behind CloudFront, AWS WAF and an ALB. Scheduled jobs run as one-off tasks from the same image.

## Consequences
- **The same image runs locally and in production;** only runtime settings differ.
- Long streams and the parallel classifier need no platform workarounds; database connections are pooled; no cold starts delay the first words of a reply.
- **Fixed cost at low traffic** (tasks, load balancer, NAT). Lambda via OpenNext would cost almost nothing when idle; it's the better choice if idle cost matters most. Mitigations: VPC endpoints, Graviton tasks.
- At large scale, always-on containers become cheaper than per-invocation pricing, so this choice gets stronger with traffic.

## Links
[05 §2](../05-basic-design.md#2-architecture) · [05 §3](../05-basic-design.md#3-if-this-were-funded-production-choices)
