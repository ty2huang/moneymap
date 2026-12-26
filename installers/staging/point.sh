#!/usr/bin/env bash
# Has staging servers update to the newest staging build. They look for its manifest in the pre-release "staging". The web
# app on staging links to the setup program and packages there.
set -euo pipefail

manifest=moneymap-server-update.json
builds=$("$(dirname "$0")/builds.sh")
read -r newest commit _ <<<"$builds"
[[ -n $newest ]] || exit 0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
gh release download "$newest" --dir "$work/newest"

assets=$(gh api --paginate "repos/$GH_REPO/releases?per_page=100" --jq \
  '.[] | select(.tag_name == "staging" and (.draft | not)) | "exists", .assets[].name')
if [[ -z $assets ]]; then
  gh release create staging --target "$commit" --prerelease --latest=false --title "Newest staging build" \
    --notes "A copy of the newest staging build, for testing only. Staging servers look here for updates."
elif [[ -z $(comm -23 <(cd "$work/newest" && printf '%s\n' * | sort) <(sort <<<"$assets")) ]]; then
  gh release download staging --pattern "$manifest" --output "$work/current"
  # Replacing it deletes it for a moment.
  if cmp --quiet "$work/newest/$manifest" "$work/current"; then exit; fi
fi
mv "$work/newest/$manifest" "$work/"
gh release upload staging "$work"/newest/* --clobber
# Last, because the manifest says that all of them are the newest.
gh release upload staging "$work/$manifest" --clobber
echo "The newest is $newest"
