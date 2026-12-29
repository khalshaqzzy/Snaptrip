# syntax=docker/dockerfile:1.7

FROM node:22.20-bookworm-slim AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.8.0 --activate

FROM base AS builder
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

RUN pnpm install --frozen-lockfile

COPY packages/shared packages/shared
COPY apps/api apps/api

RUN pnpm --filter @snaptrip/shared build \
  && pnpm --filter @snaptrip/api build

FROM base AS prod-deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

RUN pnpm install --frozen-lockfile --prod --filter @snaptrip/api...

FROM node:22.20-bookworm-slim AS runtime
WORKDIR /app

RUN groupadd --gid 10001 snaptrip \
  && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin snaptrip \
  && mkdir -p /data/uploads_public /data/uploads_private \
  && chown -R 10001:10001 /data \
  && chmod 0755 /data/uploads_public \
  && chmod 0700 /data/uploads_private

COPY --from=prod-deps --chown=10001:10001 /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=prod-deps --chown=10001:10001 /app/node_modules ./node_modules
COPY --from=prod-deps --chown=10001:10001 /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=prod-deps --chown=10001:10001 /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=prod-deps --chown=10001:10001 /app/apps/api/package.json ./apps/api/package.json
COPY --from=prod-deps --chown=10001:10001 /app/apps/api/node_modules ./apps/api/node_modules

COPY --from=builder --chown=10001:10001 /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder --chown=10001:10001 /app/apps/api/dist ./apps/api/dist
COPY --chown=10001:10001 apps/api/migrations ./apps/api/migrations
COPY --chown=10001:10001 scripts/migrate.mjs scripts/db.mjs ./scripts/
COPY --chown=10001:10001 content ./content

RUN ln -sfn /app/apps/api/node_modules/pg /app/node_modules/pg

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    UPLOADS_PRIVATE_DIR=/data/uploads_private \
    UPLOADS_PUBLIC_DIR=/data/uploads_public

USER 10001:10001
EXPOSE 3000

CMD ["node", "apps/api/dist/main.js"]
