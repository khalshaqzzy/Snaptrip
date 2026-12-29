# syntax=docker/dockerfile:1.7

FROM node:22.20-bookworm-slim AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@11.8.0 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/api/package.json apps/api/package.json

RUN pnpm install --frozen-lockfile

COPY packages/shared packages/shared
COPY apps/web apps/web
COPY scripts/check-web-bundle.mjs scripts/check-web-bundle.mjs

ARG VITE_GOOGLE_MAPS_BROWSER_API_KEY=""
ARG VITE_GOOGLE_MAPS_MAP_ID=""

ENV VITE_DATA_PROVIDER=http \
    VITE_GOOGLE_MAPS_BROWSER_API_KEY=${VITE_GOOGLE_MAPS_BROWSER_API_KEY} \
    VITE_GOOGLE_MAPS_MAP_ID=${VITE_GOOGLE_MAPS_MAP_ID}

RUN pnpm --filter @snaptrip/shared build \
  && pnpm --filter @snaptrip/web build \
  && node scripts/check-web-bundle.mjs

FROM caddy:2.9-alpine AS runtime

RUN apk add --no-cache libcap \
  && addgroup -g 10002 -S snaptrip \
  && adduser -u 10002 -S -G snaptrip -H -s /sbin/nologin snaptrip \
  && setcap cap_net_bind_service=+ep /usr/bin/caddy \
  && mkdir -p /srv /var/www/uploads /data /config /etc/caddy \
  && chown -R 10002:10002 /srv /var/www /data /config /etc/caddy

COPY --from=builder --chown=10002:10002 /app/apps/web/dist /srv
COPY --chown=10002:10002 deploy/caddy/Caddyfile /etc/caddy/Caddyfile

USER 10002:10002
EXPOSE 80 443

CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
