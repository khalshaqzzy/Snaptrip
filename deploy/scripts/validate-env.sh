#!/usr/bin/env bash
set -euo pipefail

# Validates a rendered production .env file without ever printing secret values.
ENV_FILE="${1:?env file path required}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Env file not found: ${ENV_FILE}" >&2
  exit 1
fi

REQUIRED_VARS=(
  POSTGRES_USER
  POSTGRES_PASSWORD
  POSTGRES_DB
  DATABASE_URL
  SESSION_SECRET
  APP_ORIGIN
  SITE_ADDRESS
  WWW_SITE_ADDRESS
  PRIMARY_HOST
  GOOGLE_CLOUD_PROJECT
  GOOGLE_CLOUD_LOCATION
  VERTEX_MODEL
  VERTEX_THINKING_LEVEL
  GOOGLE_MAPS_SERVER_API_KEY
  VITE_GOOGLE_MAPS_BROWSER_API_KEY
  VITE_GOOGLE_MAPS_MAP_ID
  GOOGLE_OAUTH_CLIENT_ID
  GOOGLE_OAUTH_CLIENT_SECRET
  GOOGLE_OAUTH_REDIRECT_URI
)

missing=()
for var in "${REQUIRED_VARS[@]}"; do
  val="$(awk -F= -v k="${var}" '$1 == k { sub(/^[^=]*=/, ""); print; exit }' "${ENV_FILE}")"
  if [[ -z "${val}" ]]; then
    missing+=("${var}")
  fi
done

if (( ${#missing[@]} > 0 )); then
  echo "Missing or empty required production env vars: ${missing[*]}" >&2
  exit 1
fi

SESSION_LEN="$(awk -F= '$1 == "SESSION_SECRET" { sub(/^[^=]*=/, ""); printf "%d", length($0); exit }' "${ENV_FILE}")"
if (( SESSION_LEN < 32 )); then
  echo "SESSION_SECRET must be at least 32 characters" >&2
  exit 1
fi

APP_ORIGIN_VAL="$(awk -F= '$1 == "APP_ORIGIN" { sub(/^[^=]*=/, ""); print; exit }' "${ENV_FILE}")"
if [[ "${APP_ORIGIN_VAL}" != https://* ]]; then
  echo "APP_ORIGIN must start with https://" >&2
  exit 1
fi

echo "PASS  env validation (${#REQUIRED_VARS[@]} required keys present)"
