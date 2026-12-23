# StudyOS server image: the API (Fastify, run with tsx) plus the built web app.
# Built on the server itself, so it matches its CPU (ARM or x86).
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY backend/package.json backend/
COPY packages/content/package.json packages/content/
COPY packages/scoring/package.json packages/scoring/
COPY packages/shared/package.json packages/shared/
# pnpm applies these patches while installing (see pnpm-workspace.yaml).
COPY patches patches
RUN pnpm install --frozen-lockfile

FROM deps AS web
COPY packages packages
COPY apps/web apps/web
RUN pnpm --filter ./apps/web build

FROM deps AS api
COPY packages packages
COPY backend backend
ENV NODE_ENV=production API_HOST=0.0.0.0 API_PORT=3001 TRUST_PROXY=1 \
    STUDYOS_AUTH=required STUDYOS_STORAGE_DIR=/data/storage
WORKDIR /app/backend
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Migrations and the content files are applied on every start; both are safe to repeat.
CMD ["sh", "-c", "pnpm -s db:migrate && pnpm -s db:seed && exec pnpm -s start"]

# The HTTPS front door: serves the web app and passes /api to the API.
# Caddy gets and renews the HTTPS certificate by itself.
FROM caddy:2 AS proxy
COPY --from=web /app/apps/web/dist /srv
COPY deploy/Caddyfile /etc/caddy/Caddyfile
