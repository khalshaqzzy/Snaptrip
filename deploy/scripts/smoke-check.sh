#!/usr/bin/env bash
set -euo pipefail

# External smoke check against the live production deployment.
# Usage: smoke-check.sh <domain> <expected_release_sha>

DOMAIN="${1:?domain required (e.g. snaptrip.site)}"
EXPECTED_SHA="${2:?expected release sha required}"
HTTPS_URL="https://${DOMAIN}"
HTTP_URL="http://${DOMAIN}"

pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1" >&2; exit 1; }

echo "==> 1. HTTP -> HTTPS redirect"
REDIR_CODE="$(curl -sS -o /dev/null -w '%{http_code}' "${HTTP_URL}/")"
[[ "${REDIR_CODE}" == "308" || "${REDIR_CODE}" == "301" ]] || fail "HTTP redirect returned ${REDIR_CODE}"
pass "HTTP -> HTTPS (${REDIR_CODE})"

echo "==> 2. /api/ready matches ${EXPECTED_SHA}"
READY_JSON="$(curl -fsS "${HTTPS_URL}/api/ready")"
echo "${READY_JSON}" | grep -q '"status":"ok"' || fail "/api/ready not ok: ${READY_JSON}"
echo "${READY_JSON}" | grep -q "\"release\":\"${EXPECTED_SHA}\"" || fail "/api/ready release mismatch: ${READY_JSON}"
pass "/api/ready (${EXPECTED_SHA})"

echo "==> 3. /api/feed & /api/stories/bali-temples-and-coffee"
curl -fsS "${HTTPS_URL}/api/feed" | grep -q 'bali-temples-and-coffee' || fail "/api/feed missing seeded story"
curl -fsS "${HTTPS_URL}/api/stories/bali-temples-and-coffee" | grep -q '"slug":"bali-temples-and-coffee"' || fail "/api/stories/bali-temples-and-coffee failed"
pass "/api/feed & /api/stories/:slug"

echo "==> 4. Missing /uploads/* returns 404"
MISSING_CODE="$(curl -sS -o /dev/null -w '%{http_code}' "${HTTPS_URL}/uploads/seed/does-not-exist.webp")"
[[ "${MISSING_CODE}" == "404" ]] || fail "missing upload returned ${MISSING_CODE}"
pass "missing /uploads/* -> 404"

echo "==> 5. Security headers on /"
HEADERS="$(curl -fsSI "${HTTPS_URL}/")"
echo "${HEADERS}" | grep -iq "^strict-transport-security:" || fail "missing HSTS"
echo "${HEADERS}" | grep -iq "^x-content-type-options: nosniff" || fail "missing X-Content-Type-Options"
echo "${HEADERS}" | grep -iq "^x-frame-options: DENY" || fail "missing X-Frame-Options"
echo "${HEADERS}" | grep -iq "^content-security-policy:" || fail "missing CSP"
pass "security headers"

echo "ALL EXTERNAL SMOKE CHECKS PASSED for ${HTTPS_URL} (${EXPECTED_SHA})!"
