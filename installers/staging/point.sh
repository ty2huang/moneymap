#!/usr/bin/env bash
# Has staging servers update to the newest staging build. They look for its manifest in the pre-release "staging". The web
# app on staging links to the setup program there.
set -euo pipefail

manifest=moneymap-server-update.json
setup=MoneyMap-Server-Staging-Setup.exe
builds=$("$(dirname "$0")/builds.sh")
read -r newest commit _ <<<"$builds"
[[ -n $newest ]] || exit 0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
gh release download "$newest" --pattern "$manifest" --pattern "$setup" --dir "$work"

assets=$(gh api --paginate "repos/$GH_REPO/releases?per_page=100" --jq \
  '.[] | select(.tag_name == "staging" and (.draft | not)) | "exists", .assets[].name')
if [[ -z $assets ]]; then
  gh release create staging --target "$commit" --prerelease --latest=false --title "Newest staging build" \
    --notes "A copy of the newest staging build, for testing only. Staging servers look here for updates."
elif [[ $(grep --count --line-regexp --fixed-strings --regexp "$manifest" --regexp "$setup" <<<"$assets") == 2 ]]; then
  gh release download staging --pattern "$manifest" --output "$work/current"
  # Replacing it deletes it for a moment.
  if cmp --quiet "$work/$manifest" "$work/current"; then exit; fi
fi
gh release upload staging "$work/$setup" --clobber
# Last, because the manifest says that both are the newest.
gh release upload staging "$work/$manifest" --clobber
echo "The newest is $newest"
