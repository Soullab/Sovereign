# ════════════════════════════════════════════════════════════════════════
# MAIA Sovereign Dockerfile (Portable / Multi-Arch Safe)
# - No Alpine / musl coupling
# - No PRISMA_* arch pinning
# - Stages kept as: base → deps → builder → runner (matches your compose)
# ════════════════════════════════════════════════════════════════════════

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ── Deploy-lane tripwire ──────────────────────────────────────────────────────
# On 2026-07-10 a raw `docker compose ... up -d --build maia` bypassed the
# deploy-lane lock, rollback tagging, and the pre-deploy gate — and succeeded
# quietly. A path around a gate that succeeds quietly will be taken again, so
# "deprecated" is now a behavior: this build REFUSES to proceed unless the
# deploy lane vouches for it. The token is exported by acquire_deploy_lock()
# (scripts/deploy-lock.sh) and forwarded by the compose files; each non-prod
# compose file declares its own lane in its build args. The value is constant
# by design (a per-deploy nonce would bust the layer cache every deploy); this
# is a tripwire against the QUIET bypass, not a forgery-proof credential.
# See docs/ops/DEPLOY_LANE_TOKEN.md.
ARG DEPLOY_LANE_TOKEN=""
RUN if [ -z "$DEPLOY_LANE_TOKEN" ]; then \
      echo ""; \
      echo "🛑 OUT-OF-LANE BUILD REFUSED — no DEPLOY_LANE_TOKEN reached this build."; \
      echo ""; \
      echo "   The raw compose command (docker compose ... up -d --build maia) is retired"; \
      echo "   as a deploy path: it bypasses the deploy-lane lock, rollback tagging, and"; \
      echo "   the pre-deploy gate (out-of-lane deploy incident, 2026-07-10)."; \
      echo ""; \
      echo "   Production (minisforum):"; \
      echo "     scripts/pre-deploy-gate.sh deploy-maia    # quick maia-only rebuild"; \
      echo "     scripts/deploy-production.sh deploy       # full stack + migrations + rollback tags"; \
      echo ""; \
      echo "   Local dev / other stacks: docker-compose.yml and docker-compose.staging.yml"; \
      echo "   declare their lane already. To build outside any compose file, declare"; \
      echo "   yours explicitly (a typed, greppable act — never quiet):"; \
      echo "     docker build --build-arg DEPLOY_LANE_TOKEN=local-dev ..."; \
      echo ""; \
      exit 1; \
    fi

# --- deps: install full deps (build tooling lives in devDependencies) ---
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts --legacy-peer-deps

# --- builder: prisma generate + next build (creates .next/standalone) ---
FROM base AS builder
ARG GIT_COMMIT=unknown
ARG SKIP_AETHERIC_CHECK=0
ENV NODE_ENV=production
ENV SKIP_ENV_VALIDATION=true
ENV SKIP_AETHERIC_CHECK=${SKIP_AETHERIC_CHECK}
# Build-time placeholders for Next.js static generation
ENV OPENAI_API_KEY=dummy-build-key
ENV ANTHROPIC_API_KEY=dummy-build-key
ENV MAIA_AUDIT_FINGERPRINT_SECRET=build-placeholder
# Feature flags (NEXT_PUBLIC_* must be set at build time for Next.js inlining)
ARG NEXT_PUBLIC_ENABLE_EXPLAINER_SCRIPTS=true
ENV NEXT_PUBLIC_ENABLE_EXPLAINER_SCRIPTS=${NEXT_PUBLIC_ENABLE_EXPLAINER_SCRIPTS}
ARG NEXT_PUBLIC_SHOW_BETA_BADGE=false
ENV NEXT_PUBLIC_SHOW_BETA_BADGE=${NEXT_PUBLIC_SHOW_BETA_BADGE}
# Writer's Studio Develop stage (P4R1DevelopView). Off unless the build passes 1;
# production compose passes 1 (founder ruling 2026-11-09: on for all Writer's Studio beta members).
ARG NEXT_PUBLIC_WS_DEVELOP_STAGE=0
ENV NEXT_PUBLIC_WS_DEVELOP_STAGE=${NEXT_PUBLIC_WS_DEVELOP_STAGE}
# MAIA reads the opened chapter / the whole book by herself, ONLY under the writer's own standing permission to read the saved Work
# and never in Sanctuary (the code enforces both). Off unless the build passes 1; production compose passes 1
# (founder ruling 2026-11-12: "I don't open a manuscript and NOT want her to have read it").
ARG NEXT_PUBLIC_WS_AUTO_READ=0
ENV NEXT_PUBLIC_WS_AUTO_READ=${NEXT_PUBLIC_WS_AUTO_READ}

# Install psql for SQL migrations (used by migrate service)
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client && rm -rf /var/lib/apt/lists/*

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Prisma client + engines for THIS build platform (no arch pinning)
RUN npx prisma generate

# J6A · production knowledge custody (PRIVATE-CORPUS-01, 2026-12-13). The build
# context carries the governed declaration and its exact authority record, and NO
# corpus text: the one admitted EA subject is mounted read-only from private server
# storage at runtime, where the J6 authority plane hashes it when the process
# first resolves authority (cached until restart).
# Refuse any corpus text in the image. The frozen EA witness runs wherever the
# private source is present (tests, and the governed ingest inside the container).
RUN test "$(find data/ain/source -type f 2>/dev/null | wc -l | tr -d ' ')" = "0" \
  && test -f data/ain/corpus-admission.json \
  && test "$(find docs/corpus-authority -type f | wc -l | tr -d ' ')" = "1"

# Next build (standalone output) — increase heap to avoid OOM on large codebase
RUN NODE_OPTIONS="--max-old-space-size=4096" npm run build

# --- runner: minimal runtime with standalone server ---
FROM node:22-bookworm-slim AS runner
WORKDIR /app

# Re-declare ARGs in runner stage (ARGs don't cross stages)
ARG GIT_COMMIT=unknown
ARG APP_VERSION=1.0.0
ARG BUILD_DATE=unknown
# Lane provenance baked into the image: `docker exec maia-sovereign printenv
# DEPLOY_LANE` shows which lane built what's running. The base-stage tripwire
# guarantees this is never empty on a successfully built image (pre-tripwire
# images simply lack the variable).
ARG DEPLOY_LANE_TOKEN=""

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV GIT_COMMIT=${GIT_COMMIT}
ENV APP_VERSION=${APP_VERSION}
ENV BUILD_DATE=${BUILD_DATE}
ENV DEPLOY_LANE=${DEPLOY_LANE_TOKEN}

# Install psql for migrations + curl for worker preflight health checks + ffmpeg for media processing
# + pandoc/chromium for book render + local OCR for sovereign Writer's Studio source intake.
RUN apt-get update && apt-get install -y --no-install-recommends \
    postgresql-client curl ffmpeg pandoc chromium fonts-liberation \
    tesseract-ocr tesseract-ocr-eng poppler-utils \
  && rm -rf /var/lib/apt/lists/*

# Tell Puppeteer to use the system Chromium instead of downloading its own
# (npm ci runs with --ignore-scripts in deps stage, so no download anyway).
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
ENV PUPPETEER_SKIP_DOWNLOAD=true

# Copy standalone output + static assets
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
# LISTEN-01: Sound Studio review audio lives OUTSIDE public/ and is served only by the
# gated route app/media/sound-studio/[...path] (flag + verified member). Never move it into public/.
COPY --from=builder --chown=node:node /app/private-media ./private-media

# Safety belt: ensure Prisma engines are present at runtime
# (Next standalone tracing sometimes misses .prisma/@prisma in edge cases)
COPY --from=builder --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=node:node /app/node_modules/@prisma ./node_modules/@prisma

# Migrations for Render preDeployCommand
COPY --from=builder --chown=node:node /app/database ./database
COPY --from=builder --chown=node:node /app/prisma ./prisma

# Scripts for workers (summary, comms, embedding)
COPY --from=builder --chown=node:node /app/scripts ./scripts
RUN chmod +x ./scripts/entrypoint.sh ./scripts/ensure-migrations.sh

# Full node_modules for worker scripts (tsx, Anthropic SDK, pg, etc.)
# Workers run via `npx tsx` and need the full dependency tree.
# Next.js standalone bundles its own deps, so this doesn't conflict.
COPY --from=builder --chown=node:node /app/node_modules ./node_modules

# Lib dependencies for worker scripts
COPY --from=builder --chown=node:node /app/lib ./lib
COPY --from=builder --chown=node:node /app/tsconfig.json ./tsconfig.json

# J6A · carry only the governed declaration into production. The admitted source
# itself is mounted read-only at /app/data/ain/source (PRIVATE-CORPUS-01).
COPY --from=builder --chown=node:node /app/data/ain/corpus-admission.json ./data/ain/corpus-admission.json
COPY --from=builder --chown=node:node /app/docs/corpus-authority ./docs/corpus-authority

# Create media storage directory owned by node (volume mounts inherit this)
RUN mkdir -p /app/data/media /app/data/workbench /app/data/team-library && chown -R node:node /app/data/media /app/data/workbench /app/data/team-library

# Audit trail (lib/security/auditLog.ts) — must be writable by the node user;
# without this every audit write fails EACCES and the trail is silently empty.
RUN mkdir -p /app/data/audit-logs && chown -R node:node /app/data/audit-logs

# Create vault storage directory with world-writable permissions.
# 0777 (not chown node) because userns-remapped Docker maps the container's uid=1000
# to a DIFFERENT host uid than 1000, so ownership is unpredictable across hosts.
# world-writable ensures any UID mapping can write. This also seeds the permissions
# for NEW named volumes (Docker copies image dir perms on first mount).
RUN mkdir -p /app/data/vault && chmod 0777 /app/data/vault

USER node
EXPOSE 3000

# NOTE: No HEALTHCHECK in Dockerfile - use service-specific healthchecks in docker-compose.yml
# This prevents confusion when the same image is used for web (maia) vs worker (maia-embed-worker)

CMD ["node", "server.js"]
