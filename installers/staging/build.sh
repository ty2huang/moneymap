#!/usr/bin/env bash
# Builds the setup program of MoneyMap Server (Staging), in Git Bash on Windows with Inno Setup:
#   build.sh <version like 1.2.3-staging.4> <address of the cloud> <folder>
# See build-server.sh for what the tests of updates set.
set -euo pipefail

version=$1 cloud=$2
mkdir -p "$3"
out=$(cd "$3" && pwd)
cd "$(dirname "$0")/../.."
[[ $version == *-staging.* ]] || { echo "$version isn't a staging version" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

installers/build-server.sh "$version" "$cloud" windows amd64 "$work"
pnpm --filter @moneymap/server-desktop build:app "$version"
installers/windows/build-setup.sh "$version" "$work/moneymap-server.exe" \
  apps/server/desktop/bin/moneymap-server-desktop.exe "$out"
