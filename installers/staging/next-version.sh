#!/usr/bin/env bash
# Prints the version that a staging build of the checked out commit gets: the one after the newest release, and a number
# that goes up with each build. Prints nothing if the newest staging build has the same server. Needs the git history.
set -euo pipefail
cd "$(dirname "$0")/../.."

builds=$(installers/staging/builds.sh)
read -r newest commit _ <<<"$builds"

# What the setup program is built from. VERSION is only for releases.
uses=(
  apps/server packages/contract pnpm-lock.yaml
  apps/web/src/{backups,lib,styles,ui}
  installers/build-server.sh installers/windows installers/staging/build.sh
  ':!apps/server/VERSION' ':!*.md' ':!*_test.go' ':!*.test.ts' ':!*.test.tsx'
)
if [[ -n $newest ]]; then
  if git merge-base --is-ancestor HEAD "$commit" || git diff --quiet "$commit" HEAD -- "${uses[@]}"; then
    echo "The server is the same as in $newest" >&2
    exit
  fi
fi

released=$(gh release view --json tagName --jq .tagName)
IFS=. read -r major minor patch <<<"${released#v}"
number=${newest##*.}
echo "$major.$minor.$((patch + 1))-staging.$((${number:-0} + 1))"
