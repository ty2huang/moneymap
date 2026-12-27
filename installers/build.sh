#!/usr/bin/env bash
# Builds what a release has for the command line: ./installers/build.sh <version> <address of the cloud> <folder>
# See edition.sh for the staging one, and build-server.sh for what the tests of updates set.
set -euo pipefail
cd "$(dirname "$0")/.."

version=$1 cloud=$2
# shellcheck source=installers/edition.sh
source installers/edition.sh
mkdir -p "$3"
out=$(cd "$3" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

build() { installers/build-server.sh "$version" "$cloud" "$1" "$2" "$work/$1-$2"; }

for arch in amd64 arm64; do
  build linux "$arch"
  tar -C "$work/linux-$arch" --owner=0 --group=0 -czf "$out/$command-linux-$arch.tar.gz" moneymap-server
done
build windows amd64
rm -f "$out/$command-windows-amd64.zip"
(
  cd "$work/windows-amd64"
  # Git Bash on GitHub's Windows computers has no zip.
  if command -v zip >/dev/null; then
    zip -qX "$out/$command-windows-amd64.zip" moneymap-server.exe
  else
    7z a -bso0 "$out/$command-windows-amd64.zip" moneymap-server.exe
  fi
)

for script in install.sh install.ps1; do fill_in "installers/$script" 644 "$out/$script"; done
# On Windows, sha256sum puts a star before each name, which the install scripts don't expect.
(cd "$out" && rm -f SHA256SUMS && sha256sum -- * | sed 's/ \*/  /' >"$work/SHA256SUMS" && mv "$work/SHA256SUMS" .)
