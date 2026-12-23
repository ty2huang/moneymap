#!/usr/bin/env bash
# Installs, updates and removes the package with the desktop app for real:
#   deb.sh <.deb> <its version> <newer .deb> <its version>
set -euo pipefail

old=$(realpath "$1") old_version=$2 new=$(realpath "$3") new_version=$4
data=$HOME/.local/share/moneymap
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}

fail() {
  echo "FAILED: $1" >&2
  systemctl --user status moneymap-server >&2 || true
  journalctl --user -u moneymap-server -n 50 --no-pager >&2 || true
  exit 1
}
step() { echo "== $1"; }

install_package() { sudo DEBIAN_FRONTEND=noninteractive apt-get install --yes "$1"; }
running_version() { curl -fsS http://127.0.0.1:47821/healthz 2>/dev/null | jq -r .version; }
# An update restarts the service without waiting until it answers.
expect_version() {
  for _ in $(seq 30); do
    [ "$(running_version)" = "$1" ] && return
    sleep 1
  done
  fail "the running server is version $(running_version), not $1"
}

step "Install"
sudo apt-get update -q
install_package "$old"
moneymap-server install
expect_version "$old_version"
program=$(readlink "/proc/$(systemctl --user show moneymap-server --property=MainPID --value)/exe")
[ "$program" = /usr/lib/moneymap/moneymap-server ] || fail "the service runs $program"
key=$(sha256sum "$data/server-key.pem")

step "Open the desktop app"
sudo DEBIAN_FRONTEND=noninteractive apt-get install --yes xvfb
xvfb-run --auto-servernum moneymap-server-desktop &
app=$!
sleep 10
kill -0 "$app" || fail "the desktop app closed by itself"
kill "$app"

step "Update"
install_package "$new"
expect_version "$new_version"
[ "$(sha256sum "$data/server-key.pem")" = "$key" ] || fail "the update lost the server's key"

step "Remove"
sudo apt-get remove --yes moneymap-server
if running_version >/dev/null; then fail "the server is still running"; fi
if systemctl --user is-enabled moneymap-server; then fail "the service is still turned on"; fi
[ "$(sha256sum "$data/server-key.pem")" = "$key" ] || fail "removing it removed the records"

step "Install again, with the records that were kept"
install_package "$new"
moneymap-server install
expect_version "$new_version"
[ "$(sha256sum "$data/server-key.pem")" = "$key" ] || fail "installing again replaced the records"
echo "Everything passed."
