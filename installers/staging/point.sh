#!/usr/bin/env bash
# Has staging servers update to the newest staging build. They look for its manifest in the pre-release "staging".
set -euo pipefail

manifest=moneymap-server-update.json
builds=$("$(dirname "$0")/builds.sh")
read -r newest commit _ <<<"$builds"
[[ -n $newest ]] || exit 0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
gh release download "$newest" --pattern "$manifest" --dir "$work"

assets=$(gh api --paginate "repos/$GH_REPO/releases?per_page=100" --jq \
  '.[] | select(.tag_name == "staging" and (.draft | not)) | "exists", .assets[].name')
if [[ -z $assets ]]; then
  gh release create staging --target "$commit" --prerelease --latest=false --title "Newest staging build" \
    --notes "Tells staging servers which build is the newest. Not for people."
elif grep --quiet --line-regexp --fixed-strings "$manifest" <<<"$assets"; then
  gh release download staging --pattern "$manifest" --output "$work/current"
  # Replacing it deletes it for a moment.
  if cmp --quiet "$work/$manifest" "$work/current"; then exit; fi
fi
gh release upload staging "$work/$manifest" --clobber
echo "The newest is $newest"
