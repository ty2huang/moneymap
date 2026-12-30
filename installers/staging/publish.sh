#!/usr/bin/env bash
# Publishes a staging build on GitHub: publish.sh <version> <folder with its files>
# UPDATE_SIGNING_KEY has the key for staging, and GITHUB_SHA the commit it was built from.
set -euo pipefail

version=$1 files=$(cd "$2" && pwd)
cd "$(dirname "$0")/../.."

builds=$(installers/staging/builds.sh)
if grep --quiet --line-regexp --fixed-strings "v$version $GITHUB_SHA" <<<"$builds"; then
  echo "An earlier attempt published it"
  exit
fi

# Each of the computers that built them only had some.
(cd "$files" && rm -f SHA256SUMS && sums=$(sha256sum -- *) && echo "$sums" >SHA256SUMS)
(cd apps/server &&
  go run -ldflags "-X github.com/ty2huang/moneymap/apps/server/internal/edition.name=staging" ./cmd/sign-release "$version" "$files")
gh release create "v$version" "$files"/* --target "$GITHUB_SHA" --prerelease --latest=false \
  --title "MoneyMap Server (Staging) $version" \
  --notes "For testing only. It's what \`main\` had at $GITHUB_SHA, and only connects to staging."
