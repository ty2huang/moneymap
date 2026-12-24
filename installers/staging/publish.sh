#!/usr/bin/env bash
# Publishes a staging build on GitHub, which staging servers then update to: publish.sh <version> <folder with its files>
# UPDATE_SIGNING_KEY has the key for staging, and GITHUB_SHA the commit it was built from.
set -euo pipefail

version=$1 files=$(cd "$2" && pwd)
manifest=moneymap-server-update.json
cd "$(dirname "$0")/../../apps/server"

go run -ldflags "-X github.com/ty2huang/moneymap/apps/server/internal/edition.name=staging" ./cmd/sign-release "$version" "$files"
gh release create "v$version" "$files"/* --target "$GITHUB_SHA" --prerelease --latest=false \
  --title "MoneyMap Server (Staging) $version" \
  --notes "For testing only. It's what \`main\` had at $GITHUB_SHA, and only connects to staging."

# Staging servers look here. It's last, so that they never find a build that isn't complete.
gh release view staging >/dev/null 2>&1 ||
  gh release create staging --target "$GITHUB_SHA" --prerelease --latest=false --title "Newest staging build" \
    --notes "Tells staging servers which build is the newest. Not for people."
gh release upload staging "$files/$manifest" --clobber
