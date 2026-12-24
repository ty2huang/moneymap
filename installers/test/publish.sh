#!/usr/bin/env bash
# Puts a version where the servers in the update tests look for it:
#   publish.sh <folder with a release's files> <its version> <folder that's served>
# UPDATE_KEY_FILE has the test's own key, which those servers were built to trust.
set -euo pipefail

files=$1 version=$2 served=$3
release=$served/download/v$version newest=$served/latest/download edition=
if [[ $version == *-staging.* ]]; then newest=$served/download/staging edition=staging; fi
mkdir -p "$release" "$(dirname "$newest")"
cp "$files"/* "$release/"
release=$(cd "$release" && pwd)
UPDATE_SIGNING_KEY=$(cat "$UPDATE_KEY_FILE")
export UPDATE_SIGNING_KEY
internal=github.com/ty2huang/moneymap/apps/server/internal
public=$(openssl pkey -in "$UPDATE_KEY_FILE" -pubout -outform DER | tail -c 32 | base64)
(cd "$(dirname "$0")/../../apps/server" &&
  go run -ldflags "-X $internal/release.publicKeys=$public -X $internal/edition.name=$edition" \
    ./cmd/sign-release "$version" "$release")
cp -R "$release" "$newest.new"
rm -rf "$newest"
mv "$newest.new" "$newest"
