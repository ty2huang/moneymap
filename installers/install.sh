#!/bin/sh
# Installs MoneyMap Server on Linux, or updates it. Run it as yourself, without sudo:
#   curl -fsSL https://github.com/ty2huang/moneymap/releases/latest/download/install.sh | sh
set -eu

fail() {
  echo "$1" >&2
  exit 1
}

# A function, so that nothing runs if the download of this script is cut off.
main() {
  # The tests set MONEYMAP_DOWNLOADS to try a release before it's published.
  downloads=${MONEYMAP_DOWNLOADS:-https://github.com/ty2huang/moneymap/releases/latest/download}

  [ "$(uname -s)" = Linux ] || fail "This installs MoneyMap Server on Linux only."
  [ "$(id -u)" != 0 ] || fail "Run this as yourself, without sudo: the server runs as the person who installs it."
  case $(uname -m) in
    x86_64) arch=amd64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "MoneyMap Server needs a 64-bit Intel, AMD or ARM processor, and this one is $(uname -m)." ;;
  esac

  file=moneymap-server-linux-$arch.tar.gz
  folder=$(mktemp -d)
  trap 'rm -rf "$folder"' EXIT
  cd "$folder"

  echo "Downloading MoneyMap Server..."
  for name in "$file" SHA256SUMS; do
    curl -fsSL --retry 3 -o "$name" "$downloads/$name" || fail "Downloading $downloads/$name didn't work."
  done
  grep " $file\$" SHA256SUMS | sha256sum -c - >/dev/null 2>&1 ||
    fail "The download doesn't match its checksum, so nothing was installed. Try again in a few minutes."

  tar -xzf "$file"
  ./moneymap-server install

  case :$PATH: in
    *":$HOME/.local/bin:"*) ;;
    *) echo "To use the moneymap-server command, add $HOME/.local/bin to your PATH, or sign out and in again." ;;
  esac
}

main
