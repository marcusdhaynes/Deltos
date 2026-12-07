#!/usr/bin/env bash
set -euo pipefail
umask 077
mode="${1:-}"
case "$mode" in qa|production) ;; *) exit 2;; esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -n 1)
for name in zipalign apksigner aapt2; do test -x "$tools/$name"; done
build=src-tauri/gen/android/app/build/outputs/apk
mapfile -d '' apks < <(find "$build" -type f -name '*universal*unsigned.apk' -print0)
if [[ "${#apks[@]}" = 0 ]]; then
  mapfile -d '' apks < <(find "$build" -type f -name '*unsigned.apk' -print0)
fi
[[ "${#apks[@]}" = 1 ]] || { echo "No unique universal release APK"; exit 1; }
if [[ "$mode" = production ]]; then
  [[ "${GITHUB_REF:-}" = refs/heads/main && "${GITHUB_EVENT_NAME:-}" = workflow_dispatch ]] || exit 1
  : "${ANDROID_KEYSTORE_B64:?}" "${ANDROID_STORE_PASSWORD:?}" "${ANDROID_KEY_ALIAS:?}" "${ANDROID_SIGNER_SHA256:?}"
  printf '%s' "$ANDROID_KEYSTORE_B64" | base64 --decode > "$tmp/key.p12"
  unset ANDROID_KEYSTORE_B64
  export KEYSTORE_PASS="$ANDROID_STORE_PASSWORD" KEY_PASS="${ANDROID_KEY_PASSWORD:-$ANDROID_STORE_PASSWORD}"
  alias="$ANDROID_KEY_ALIAS"
  output=android-output/staged/Deltos.apk
else
  export KEYSTORE_PASS
  KEYSTORE_PASS=$(openssl rand -hex 24)
  export KEY_PASS="$KEYSTORE_PASS"
  alias=fixture
  keytool -genkeypair -noprompt -keystore "$tmp/key.p12" -storetype PKCS12 \
    -storepass:env KEYSTORE_PASS -keypass:env KEY_PASS -alias "$alias" \
    -keyalg RSA -keysize 3072 -validity 7 -dname "CN=Deltos QA only"
  output=android-output/Deltos-QA.apk
fi
mkdir -p "$(dirname "$output")"
"$tools/zipalign" -f -p 4 "${apks[0]}" "$tmp/aligned.apk"
"$tools/apksigner" sign --ks "$tmp/key.p12" --ks-key-alias "$alias" \
  --ks-pass env:KEYSTORE_PASS --key-pass env:KEY_PASS --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$tmp/signed.apk" > "$tmp/signer"
"$tools/aapt2" dump badging "$tmp/signed.apk" > "$tmp/badging"
if [[ "$mode" = production ]]; then
  DELTOS_ANDROID_CERT_SHA256="$ANDROID_SIGNER_SHA256" node scripts/verify-android-signer.mjs "$tmp/signer"
  cp "$tmp/signer" "$tmp/badging" android-output/staged/
else
  grep -F "package: name='com.marcusdhaynes.deltos.updaterqa'" "$tmp/badging"
fi
cp "$tmp/signed.apk" "$output"
