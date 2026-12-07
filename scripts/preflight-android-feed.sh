#!/usr/bin/env bash
set -euo pipefail
# This plan uses the read-only workflow token. No release or feed writes.
[[ "$GITHUB_REPOSITORY" = marcusdhaynes/Deltos && "$GITHUB_REF" = refs/heads/main ]] || exit 1
case "$STAGE_MODE" in first-baseline|successor) ;; *) exit 2;; esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
get_release() {
  curl --silent --show-error --max-time 30 -H "Authorization: Bearer $GH_TOKEN" \
    -H "Accept: application/vnd.github+json" -o "$2" -w '%{http_code}' \
    "https://api.github.com/repos/$GITHUB_REPOSITORY/releases/tags/$1"
}
state=$(curl --silent --show-error --max-time 30 -H "Authorization: Bearer $GH_TOKEN" \
  -H "Accept: application/vnd.github+json" -o "$tmp/feed-file.json" -w '%{http_code}' \
  "https://api.github.com/repos/$GITHUB_REPOSITORY/contents/deltos-update.json?ref=android-update-feed")
if [[ "$STAGE_MODE" = first-baseline ]]; then
  [[ "$state" = 404 ]] || { echo "First-baseline mode requires an uninitialized feed (HTTP 404)."; exit 1; }
else
  [[ "$state" = 200 ]] || { echo "Successor mode requires an initialized feed."; exit 1; }
  jq -er '.encoding as $enc | select($enc == "base64" and .type=="file" and .size<=16384) | .content' \
    "$tmp/feed-file.json" | base64 --decode > "$tmp/prior.json"
  prior_tag=$(jq -er '.tag | select(test("^deltos-android-[1-9][0-9]{0,9}$"))' "$tmp/prior.json")
  [[ "$(get_release "$prior_tag" "$tmp/prior-release.json")" = 200 ]]
  prior_digest=$(jq -er '.sha256 | select(test("^[a-f0-9]{64}$"))' "$tmp/prior.json")
  jq -e --arg digest "sha256:$prior_digest" \
    '.draft==false and .immutable==true and ([.assets[]|select(.name=="Deltos.apk" and .digest==$digest)]|length==1)' \
    "$tmp/prior-release.json" >/dev/null
fi
output=android-output/staged
node scripts/stage-android-update.mjs "$output/badging" "$output/signer" "$output/Deltos.apk" \
  "$STAGE_MODE" "$tmp/prior.json" > "$tmp/deltos-update.json"
tag=$(jq -er '.tag' "$tmp/deltos-update.json")
[[ "$(get_release "$tag" "$tmp/candidate-release.json")" = 404 ]] || {
  echo "Desired version already exists or release lookup failed; will not stage an occupied tag."; exit 1;
}
tag_state=$(curl --silent --show-error --max-time 30 -H "Authorization: Bearer $GH_TOKEN" \
  -H "Accept: application/vnd.github+json" -o "$tmp/git-tag.json" -w '%{http_code}' \
  "https://api.github.com/repos/$GITHUB_REPOSITORY/git/ref/tags/$tag")
[[ "$tag_state" = 404 ]] || { echo "Desired Git tag already exists or tag lookup failed."; exit 1; }
cp "$tmp/deltos-update.json" "$output/deltos-update.json"
jq -n --arg commit "$GITHUB_SHA" --arg mode "$STAGE_MODE" \
  '{sourceCommit:$commit,mode:$mode,published:false}' > "$output/staging-record.json"
echo "Validated staged APK, immutable version name and manifest; nothing was published."
