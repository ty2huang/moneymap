#!/usr/bin/env bash
# Builds what a release has for the command line: ./installers/build.sh <version> <address of the cloud> <folder>
set -euo pipefail
cd "$(dirname "$0")/.."

version=$1 cloud=$2
mkdir -p "$3"
out=$(cd "$3" && pwd)
module=github.com/ty2huang/moneymap/apps/server
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

build() {
  mkdir "$work/$1-$2"
  (
    cd apps/server
    CGO_ENABLED=0 GOOS=$1 GOARCH=$2 go build -trimpath \
      -ldflags "-s -w -X main.defaultCloud=$cloud -X $module/internal/httpapi.Version=$version" \
      -o "$work/$1-$2/" ./cmd/moneymap-server
  )
}

for arch in amd64 arm64; do
  build linux "$arch"
  tar -C "$work/linux-$arch" --owner=0 --group=0 -czf "$out/moneymap-server-linux-$arch.tar.gz" moneymap-server
done
build windows amd64
rm -f "$out/moneymap-server-windows-amd64.zip"
(cd "$work/windows-amd64" && zip -qX "$out/moneymap-server-windows-amd64.zip" moneymap-server.exe)

cp installers/install.sh installers/install.ps1 "$out/"
(cd "$out" && rm -f SHA256SUMS && sha256sum -- * >"$work/SHA256SUMS" && mv "$work/SHA256SUMS" .)
