#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COMPOSE_FILE="${ROOT_DIR}/deploy/compose/docker-compose.remote.yml"
PROJECT_NAME="snaptrip-parity-$$"
HTTP_PORT="${PARITY_HTTP_PORT:-18080}"
HTTPS_PORT="${PARITY_HTTPS_PORT:-18443}"
RELEASE_SHA="local-parity-test"
BASE_URL="http://127.0.0.1:${HTTP_PORT}"

TMP_ENV="$(mktemp)"
chmod 0600 "${TMP_ENV}"

cleanup() {
  local status=$?
  echo "Cleaning up parity stack (${PROJECT_NAME})..."
  docker compose -p "${PROJECT_NAME}" -f "${COMPOSE_FILE}" --env-file "${TMP_ENV}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -f "${TMP_ENV}"
  exit "${status}"
}
trap cleanup EXIT

cat > "${TMP_ENV}" <<EOF
RELEASE_SHA=${RELEASE_SHA}
POSTGRES_USER=snaptrip
POSTGRES_PASSWORD=parity-local-password-only
POSTGRES_DB=snaptrip
DATABASE_URL=postgres://snaptrip:parity-local-password-only@postgres:5432/snaptrip
SESSION_SECRET=parity-local-session-secret-at-least-32-chars-long
APP_ORIGIN=http://127.0.0.1:${HTTP_PORT}
HTTP_BIND=127.0.0.1:${HTTP_PORT}
HTTPS_BIND=127.0.0.1:${HTTPS_PORT}
SITE_ADDRESS=http://:80
WWW_SITE_ADDRESS=http://www.snaptrip.local:80
PRIMARY_HOST=127.0.0.1:${HTTP_PORT}
CADDY_AUTO_HTTPS=auto_https off
HSTS_HEADER=max-age=0
EOF

dc() {
  docker compose -p "${PROJECT_NAME}" -f "${COMPOSE_FILE}" --env-file "${TMP_ENV}" "$@"
}

pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1" >&2; exit 1; }

echo "==> 1. Validate compose config"
dc config --quiet
pass "compose config"

echo "==> 2. Build api & edge images"
dc build api edge
pass "docker build (api + edge)"

echo "==> 3. Start postgres and run one-shot migrate + seed"
dc up -d --wait postgres
dc --profile operations run --rm migrate
dc --profile operations run --rm seed
pass "postgres + migrate + seed"

echo "==> 4. Start api & edge"
dc up -d --wait api edge
pass "api & edge healthy"

echo "==> 5. Verify Caddyfile validation inside edge"
dc exec -T edge caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
pass "caddy validate"

echo "==> 6. Verify non-root UIDs in api and edge"
API_UID="$(dc exec -T api id -u)"
EDGE_UID="$(dc exec -T edge id -u)"
[[ "${API_UID}" != "0" ]] || fail "api running as root (uid=${API_UID})"
[[ "${EDGE_UID}" != "0" ]] || fail "edge running as root (uid=${EDGE_UID})"
pass "non-root UIDs (api=${API_UID}, edge=${EDGE_UID})"

echo "==> 7. Verify /api/health and /api/ready with RELEASE_SHA"
HEALTH_JSON="$(curl -fsS "${BASE_URL}/api/health")"
READY_JSON="$(curl -fsS "${BASE_URL}/api/ready")"
echo "${HEALTH_JSON}" | grep -q "\"release\":\"${RELEASE_SHA}\"" || fail "health missing release: ${HEALTH_JSON}"
echo "${READY_JSON}" | grep -q "\"status\":\"ok\"" || fail "ready not ok: ${READY_JSON}"
echo "${READY_JSON}" | grep -q "\"release\":\"${RELEASE_SHA}\"" || fail "ready missing release: ${READY_JSON}"
pass "/api/health & /api/ready"

echo "==> 8. Verify SPA routes and security headers"
for route in "/" "/explore" "/trips" "/saved" "/new" "/t/bali-temples-and-coffee"; do
  CODE="$(curl -sS -o /dev/null -w '%{http_code}' "${BASE_URL}${route}")"
  [[ "${CODE}" == "200" ]] || fail "SPA route ${route} returned ${CODE}"
done
HEADERS="$(curl -sSI "${BASE_URL}/")"
echo "${HEADERS}" | grep -iq "^x-content-type-options: nosniff" || fail "missing X-Content-Type-Options"
echo "${HEADERS}" | grep -iq "^x-frame-options: DENY" || fail "missing X-Frame-Options"
echo "${HEADERS}" | grep -iq "^content-security-policy:" || fail "missing CSP"
if echo "${HEADERS}" | grep -iq "^server:"; then fail "Server header should be stripped"; fi
pass "SPA routes & security headers"

echo "==> 9. Verify /api/feed returns seeded entries and has no compression on /api/*"
FEED_HEADERS="$(curl -sSD - -o /tmp/parity-feed-$$.json -H "Accept-Encoding: gzip, br" "${BASE_URL}/api/feed")"
echo "${FEED_HEADERS}" | grep -iq "^content-encoding:" && fail "/api/* should not be compressed (SSE parity)"
grep -q "bali-temples-and-coffee" /tmp/parity-feed-$$.json || fail "/api/feed missing seeded story"
rm -f /tmp/parity-feed-$$.json
pass "/api/feed & uncompressed /api/*"

echo "==> 10. Verify /uploads/seed/* immutable caching & missing /uploads/* returns 404"
SEED_FILE="$(dc exec -T api sh -c 'find /data/uploads_public/seed -name "*.webp" | head -n 1')"
[[ -n "${SEED_FILE}" ]] || fail "no seed webp found in uploads_public"
SEED_REL="${SEED_FILE#/data/uploads_public/}"
SEED_HDR="$(curl -sSI "${BASE_URL}/uploads/${SEED_REL}")"
echo "${SEED_HDR}" | head -n 1 | grep -q " 200 " || fail "seed image not 200: ${SEED_REL}"
echo "${SEED_HDR}" | grep -iq "cache-control:.*immutable" || fail "seed image missing immutable Cache-Control"

for missing in "/uploads/seed/no-such-trip/cover.webp" "/uploads/stories/no-such-story/photo.webp" "/uploads/other.txt"; do
  CODE="$(curl -sS -o /dev/null -w '%{http_code}' "${BASE_URL}${missing}")"
  [[ "${CODE}" == "404" ]] || fail "missing ${missing} returned ${CODE} (expected 404)"
done
pass "seed caching & missing /uploads/* -> 404"

echo "==> 11. Verify uploads_private isolation"
dc exec -T api sh -c 'printf "secret-canary" > /data/uploads_private/canary.txt'
if dc exec -T edge sh -c 'test -e /data/uploads_private/canary.txt || test -e /var/www/uploads/canary.txt'; then
  fail "uploads_private leaked into edge container"
fi
DIRECT_CODE="$(curl -sS -o /dev/null -w '%{http_code}' "${BASE_URL}/uploads/canary.txt")"
[[ "${DIRECT_CODE}" == "404" ]] || fail "/uploads/canary.txt returned ${DIRECT_CODE}"
TRAVERSAL_BODY="$(curl -sS --path-as-is "${BASE_URL}/uploads/../uploads_private/canary.txt")"
if echo "${TRAVERSAL_BODY}" | grep -q "secret-canary"; then
  fail "path traversal leaked uploads_private canary!"
fi
pass "uploads_private isolation"

echo "==> 12. Verify sharp native writeability & /uploads/stories/* no-store + immediate revocation"
dc exec -T -w /app/apps/api api node -e "
  const sharp = (await import('sharp')).default;
  const fs = await import('node:fs/promises');
  await fs.mkdir('/data/uploads_public/stories/parity-check', { recursive: true, mode: 0o755 });
  const buf = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 20, b: 30 } } }).webp().toBuffer();
  await fs.writeFile('/data/uploads_public/stories/parity-check/p1.webp', buf, { mode: 0o644 });
"
STORY_HDR="$(curl -sSI "${BASE_URL}/uploads/stories/parity-check/p1.webp")"
echo "${STORY_HDR}" | head -n 1 | grep -q " 200 " || fail "story webp not 200"
echo "${STORY_HDR}" | grep -iq "cache-control:.*no-store" || fail "story webp missing no-store"
dc exec -T api rm -rf /data/uploads_public/stories/parity-check
REVOKED_CODE="$(curl -sS -o /dev/null -w '%{http_code}' "${BASE_URL}/uploads/stories/parity-check/p1.webp")"
[[ "${REVOKED_CODE}" == "404" ]] || fail "revoked story webp returned ${REVOKED_CODE}"
pass "sharp writeability & story no-store revocation"

echo "==> 13. Verify volume persistence across restart"
dc restart postgres api edge
sleep 2
dc up -d --wait api edge
READY_AFTER="$(curl -fsS "${BASE_URL}/api/ready")"
echo "${READY_AFTER}" | grep -q "\"status\":\"ok\"" || fail "ready failed after restart"
curl -fsS "${BASE_URL}/api/feed" | grep -q "bali-temples-and-coffee" || fail "feed lost data after restart"
pass "volume persistence across restart"

echo ""
echo "ALL LOCAL PRODUCTION STACK PARITY CHECKS PASSED!"
