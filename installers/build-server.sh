#!/usr/bin/env bash
# Builds the server for one system: build-server.sh <version> <address of the cloud> <GOOS> <GOARCH> <folder>
# A version like 1.2.3-staging.4 makes it MoneyMap Server (Staging).
# FORMER_CLOUD is an address that the cloud is moving away from, so that the server also works with it there.
# The tests of updates set UPDATE_ADDRESS and UPDATE_KEYS, so that the server looks for releases there and trusts those.
set -euo pipefail

version=$1 cloud=$2 os=$3 arch=$4
mkdir -p "$5"
out=$(cd "$5" && pwd)
internal=github.com/ty2huang/moneymap/apps/server/internal

flags="-s -w -X main.defaultCloud=$cloud -X $internal/httpapi.Version=$version"
if [[ -n ${FORMER_CLOUD:-} ]]; then flags+=" -X main.formerCloud=$FORMER_CLOUD"; fi
if [[ $version == *-staging.* ]]; then flags+=" -X $internal/edition.name=staging"; fi
if [[ -n ${UPDATE_ADDRESS:-} ]]; then
  flags+=" -X $internal/release.address=$UPDATE_ADDRESS -X $internal/release.publicKeys=$UPDATE_KEYS"
fi

cd "$(dirname "$0")/../apps/server"
CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath -ldflags "$flags" -o "$out/" ./cmd/moneymap-server
