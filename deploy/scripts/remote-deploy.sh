#!/usr/bin/env bash
set -euo pipefail

# Runs on the production VM as the `deploy` user under flock.
# Expected args: <release_sha> <tarball_path> <sha256_path> <env_file_path>

RELEASE_SHA="${1:?release sha required}"
TARBALL="${2:?tarball path required}"
SHA_FILE="${3:?sha256 file path required}"
INCOMING_ENV="${4:?env file path required}"

BASE_DIR="/opt/snaptrip/production"
RELEASES_DIR="${BASE_DIR}/releases"
SHARED_DIR="${BASE_DIR}/shared"
BACKUPS_DIR="${BASE_DIR}/backups"
LOCK_FILE="${BASE_DIR}/deploy.lock"
CURRENT_LINK="${BASE_DIR}/current"
TARGET_DIR="${RELEASES_DIR}/${RELEASE_SHA}"
ENV_FILE="${SHARED_DIR}/.env"

exec 9>"${LOCK_FILE}"
flock -n 9 || { echo "Another deployment is currently running" >&2; exit 1; }

umask 077

echo "==> Verifying archive checksum for ${RELEASE_SHA}"
(cd "$(dirname "${TARBALL}")" && sha256sum -c "$(basename "${SHA_FILE}")")

PREVIOUS_DIR=""
if [[ -L "${CURRENT_LINK}" ]]; then
  PREVIOUS_DIR="$(readlink -f "${CURRENT_LINK}")"
fi

echo "==> Installing validated .env (0600)"
install -m 0600 "${INCOMING_ENV}" "${ENV_FILE}"
rm -f "${INCOMING_ENV}"

echo "==> Extracting release ${RELEASE_SHA}"
rm -rf "${TARGET_DIR}"
mkdir -p "${TARGET_DIR}"
tar -xzf "${TARBALL}" -C "${TARGET_DIR}"
rm -f "${TARBALL}" "${SHA_FILE}"

COMPOSE_FILE="${TARGET_DIR}/deploy/compose/docker-compose.remote.yml"

dc() {
  RELEASE_SHA="${RELEASE_SHA}" docker compose -p snaptrip-prod -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" "$@"
}

rollback() {
  echo "!! Deployment failed; attempting automatic rollback..." >&2
  if [[ -n "${PREVIOUS_DIR}" && -d "${PREVIOUS_DIR}" && "${PREVIOUS_DIR}" != "${TARGET_DIR}" ]]; then
    PREV_SHA="$(basename "${PREVIOUS_DIR}")"
    ln -sfn "${PREVIOUS_DIR}" "${CURRENT_LINK}"
    RELEASE_SHA="${PREV_SHA}" docker compose -p snaptrip-prod \
      -f "${PREVIOUS_DIR}/deploy/compose/docker-compose.remote.yml" \
      --env-file "${ENV_FILE}" up -d --wait --remove-orphans api edge || true
    echo "Rolled back to ${PREV_SHA}" >&2
  else
    echo "No previous release available to roll back to." >&2
  fi
}
trap rollback ERR

echo "==> Starting postgres & taking pre-migration pg_dump backup"
dc up -d --wait postgres
BACKUP_FILE="${BACKUPS_DIR}/pre-${RELEASE_SHA}-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
dc exec -T postgres sh -c 'pg_dump -U "${POSTGRES_USER:-snaptrip}" "${POSTGRES_DB:-snaptrip}"' | gzip -9 > "${BACKUP_FILE}"
chmod 0600 "${BACKUP_FILE}"
# Keep last 14 backups
ls -1t "${BACKUPS_DIR}"/*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm -f

echo "==> Building api and edge images for ${RELEASE_SHA}"
dc build api edge

echo "==> Running one-shot database migrations & idempotent seed import"
dc --profile operations run --rm migrate
dc --profile operations run --rm seed

echo "==> Bringing up api and edge"
dc up -d --wait --remove-orphans api edge

echo "==> Verifying /api/ready inside container matches ${RELEASE_SHA}"
READY_JSON="$(dc exec -T api node -e "fetch('http://127.0.0.1:3000/api/ready').then(async r => { const t = await r.text(); if (!r.ok) process.exit(1); console.log(t); })")"
echo "${READY_JSON}" | grep -q "\"release\":\"${RELEASE_SHA}\""

trap - ERR
ln -sfn "${TARGET_DIR}" "${CURRENT_LINK}"

echo "==> Pruning old releases (keeping latest 5) and unused images"
ls -1dt "${RELEASES_DIR}"/* 2>/dev/null | tail -n +6 | xargs -r rm -rf
docker image prune -f --filter "until=72h" >/dev/null 2>&1 || true

echo "==> Remote deploy of ${RELEASE_SHA} succeeded!"
