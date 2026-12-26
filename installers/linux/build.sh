#!/usr/bin/env bash
# Builds the package from nothing, on the kind of computer it's for: build.sh <version> <address of the cloud> <folder>
# It needs what the desktop app's README lists. A version like 1.2.3-staging.4 makes it the one for MoneyMap Server
# (Staging). See build-server.sh for what the tests of updates set.
set -euo pipefail

version=$1 cloud=$2
mkdir -p "$3"
out=$(cd "$3" && pwd)
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

installers/build-server.sh "$version" "$cloud" linux "$(dpkg --print-architecture)" "$work"
pnpm --filter @moneymap/server-desktop build:app "$version"
installers/linux/build-deb.sh "$version" "$work/moneymap-server" apps/server/desktop/bin/moneymap-server-desktop "$out"
