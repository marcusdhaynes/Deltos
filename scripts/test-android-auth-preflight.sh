#!/usr/bin/env bash
set -euo pipefail
export GITHUB_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export ANDROID_AUTH_BACKEND_ORIGIN=https://auth.example.invalid
guard=scripts/require-android-auth-qualification.sh
if ANDROID_NATIVE_AUTH_QUALIFIED_SHA= bash "$guard"; then exit 1; fi
if ANDROID_NATIVE_AUTH_QUALIFIED_SHA=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb bash "$guard"; then exit 1; fi
export ANDROID_NATIVE_AUTH_QUALIFIED_SHA="$GITHUB_SHA"
# All backend responses in this test are fixture functions, not network requests.
curl() {
  out=
  for ((i=1;i<=$#;i++)); do
    if [[ "${!i}" = -o ]]; then j=$((i+1)); out="${!j}"; fi
  done
  case "${!#}" in
    */health)
      printf '{"status":"%s"}' "${FIXTURE_HEALTH:-ok}" > "$out"
      printf '%s' "${FIXTURE_HTTP:-200}" ;;
    */session/token) printf '%s' "${FIXTURE_TOKEN:-401}" ;;
    *) return 1 ;;
  esac
}
export -f curl
if ANDROID_AUTH_BACKEND_ORIGIN=http://auth.example.invalid bash "$guard"; then exit 1; fi
if FIXTURE_HTTP=404 bash "$guard"; then exit 1; fi
if FIXTURE_HEALTH=broken bash "$guard"; then exit 1; fi
if FIXTURE_TOKEN=200 bash "$guard"; then exit 1; fi
bash "$guard"
echo "PASS: fail-closed authentication staging gates"
