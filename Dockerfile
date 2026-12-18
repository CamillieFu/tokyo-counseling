# The one image that runs everywhere (05 §2, ADR 0002): under docker compose locally and on ECS Fargate
# in production. Only runtime settings differ; the environment guard refuses local fallbacks in
# production (ADR 0008). No secrets are ever copied in: .dockerignore excludes every .env file.

# Pinned by digest, so a rebuild can never pick up a different base image unnoticed.
ARG NODE_IMAGE=node:24.23.0-alpine3.24@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c
ARG PNPM_VERSION=12.29.0

# ── 1. Dependencies: from the lockfile only, so this layer is reused until dependencies change ──
FROM ${NODE_IMAGE} AS deps
ARG PNPM_VERSION
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npx -y pnpm@${PNPM_VERSION} install --frozen-lockfile

# ── 2. Build: the Next.js standalone server (a self-contained server.js plus only what it needs), and
#    the jobs bundle (jobs/run.mjs: migrations and scheduled jobs, run from this same image) ──
FROM ${NODE_IMAGE} AS build
ARG PNPM_VERSION
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx -y pnpm@${PNPM_VERSION} build && npx -y pnpm@${PNPM_VERSION} build:jobs

# ── 3. Runtime: just the standalone output, run as an unprivileged user ──
FROM ${NODE_IMAGE} AS runtime
# Security updates for the system packages, and no package managers: the running app never installs
# anything, and npm, corepack and yarn bring their own dependencies (and their vulnerabilities).
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# Root-owned: the app can run its jobs and read its migrations, never change them.
COPY --from=build /app/dist/jobs/run.mjs ./jobs/run.mjs
COPY --from=build /app/src/adapters/db/migrations ./jobs/migrations
USER node
EXPOSE 3000
# Docker's own check; ECS uses the load balancer's check on the same route.
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]
