#!/usr/bin/env bash
# Puts a version where the old test server looks for updates:
#   publish.sh <folder with a release's files> <its version> <folder that's served>
# UPDATE_KEYS and UPDATE_SIGNING_KEY are the test's own keys.
set -euo pipefail

files=$1 version=$2 served=$3
release=$served/download/v$version
mkdir -p "$release" "$served/latest"
cp "$files"/* "$release/"
release=$(cd "$release" && pwd)
(cd "$(dirname "$0")/../../apps/server" &&
  go run -ldflags "-X github.com/ty2huang/moneymap/apps/server/internal/release.publicKeys=$UPDATE_KEYS" \
    ./cmd/sign-release "$version" "$release")
rm -rf "$served/latest/download"
cp -r "$release" "$served/latest/download"
