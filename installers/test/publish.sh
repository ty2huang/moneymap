#!/usr/bin/env bash
# Puts a version where the servers in the update tests look for it:
#   publish.sh <folder with a release's files> <its version> <folder that's served>
# UPDATE_KEY_FILE has the test's own key, which those servers were built to trust.
set -euo pipefail

files=$1 version=$2 served=$3
release=$served/download/v$version
mkdir -p "$release" "$served/latest"
cp "$files"/* "$release/"
release=$(cd "$release" && pwd)
UPDATE_SIGNING_KEY=$(cat "$UPDATE_KEY_FILE")
export UPDATE_SIGNING_KEY
public=$(openssl pkey -in "$UPDATE_KEY_FILE" -pubout -outform DER | tail -c 32 | base64)
(cd "$(dirname "$0")/../../apps/server" &&
  go run -ldflags "-X github.com/ty2huang/moneymap/apps/server/internal/release.publicKeys=$public" \
    ./cmd/sign-release "$version" "$release")
rm -rf "$served/latest/download"
cp -R "$release" "$served/latest/download"
