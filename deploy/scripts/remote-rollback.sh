#!/usr/bin/env bash
set -euo pipefail

# Instant rollback on the production VM as the `deploy` user.
# Usage: remote-rollback.sh [target_release_sha]

BASE_DIR="/opt/snaptrip/production"
RELEASES_DIR="${BASE_DIR}/releases"
ENV_FILE="${BASE_DIR}/shared/.env"
CURRENT_LINK="${BASE_DIR}/current"
LOCK_FILE="${BASE_DIR}/deploy.lock"

exec 9>"${LOCK_FILE}"
flock -n 9 || { echo "Another deployment/rollback is currently running" >&2; exit 1; }

CURRENT_DIR=""
if [[ -L "${CURRENT_LINK}" ]]; then
  CURRENT_DIR="$(readlink -f "${CURRENT_LINK}")"
fi

TARGET_SHA="${1:-}"
if [[ -z "${TARGET_SHA}" ]]; then
  while IFS= read -r dir; do
    if [[ -d "${dir}" && "${dir}" != "${CURRENT_DIR}" ]]; then
      TARGET_SHA="$(basename "${dir}")"
      break
    fi
  done < <(ls -1dt "${RELEASES_DIR}"/* 2>/dev/null || true)
fi

if [[ -z "${TARGET_SHA}" || ! -d "${RELEASES_DIR}/${TARGET_SHA}" ]]; then
  echo "No valid rollback release found." >&2
  exit 1
fi

TARGET_DIR="${RELEASES_DIR}/${TARGET_SHA}"
echo "==> Rolling back to ${TARGET_SHA}"

RELEASE_SHA="${TARGET_SHA}" docker compose -p snaptrip-prod \
  -f "${TARGET_DIR}/deploy/compose/docker-compose.remote.yml" \
  --env-file "${ENV_FILE}" up -d --wait --remove-orphans api edge

READY_JSON="$(RELEASE_SHA="${TARGET_SHA}" docker compose -p snaptrip-prod \
  -f "${TARGET_DIR}/deploy/compose/docker-compose.remote.yml" \
  --env-file "${ENV_FILE}" exec -T api \
  node -e "fetch('http://127.0.0.1:3000/api/ready').then(async r => { const t = await r.text(); if (!r.ok) process.exit(1); console.log(t); })")"
echo "${READY_JSON}" | grep -q "\"release\":\"${TARGET_SHA}\""

ln -sfn "${TARGET_DIR}" "${CURRENT_LINK}"
echo "==> Rollback to ${TARGET_SHA} succeeded!"
