#!/usr/bin/env bash
set -euo pipefail
# No Google account sign-in, session creation, token or private data access here.
[[ "${ANDROID_NATIVE_AUTH_QUALIFIED_SHA:-}" =~ ^[0-9a-f]{40}$ &&
   "$ANDROID_NATIVE_AUTH_QUALIFIED_SHA" = "$GITHUB_SHA" ]] || {
  echo "Blocked: no owner-reviewed real Android sign-in evidence for this exact source commit."; exit 1;
}
backend="${ANDROID_AUTH_BACKEND_ORIGIN:-}"
[[ "$backend" =~ ^https://[a-z0-9.-]+$ ]] || {
  echo "Blocked: no reviewed native auth backend HTTPS origin."; exit 1;
}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
health=$(curl --silent --show-error --max-time 20 --max-filesize 16384 -o "$tmp/health" \
  -w '%{http_code}' "$backend/health")
[[ "$health" = 200 ]] && jq -e '.status=="ok"' "$tmp/health" >/dev/null || {
  echo "Blocked: Android sign-in backend did not report healthy."; exit 1;
}
token_status=$(curl --silent --show-error --max-time 20 --max-filesize 16384 -o /dev/null \
  -w '%{http_code}' "$backend/session/token")
[[ "$token_status" = 401 ]] || {
  echo "Blocked: backend did not reject a no-credentials token request."; exit 1;
}
echo "Owner-reviewed exact-commit native sign-in evidence and read-only backend checks present."
