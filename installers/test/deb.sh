#!/usr/bin/env bash
# Installs, updates and removes the package with the desktop app for real:
#   deb.sh <.deb> <its version> <newer .deb> <its version>
set -euo pipefail

old=$(realpath "$1") old_version=$2 new=$(realpath "$3") new_version=$4
data=$HOME/.local/share/moneymap app_id=io.github.ty2huang.moneymap.server
cache=$HOME/.cache/$app_id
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
expect_program() {
  local program
  program=$(readlink "/proc/$(systemctl --user show moneymap-server --property=MainPID --value)/exe")
  [ "$program" = "$1" ] || fail "the service runs $program, not $1"
}

step "Install"
sudo apt-get update -q
install_package "$old"
moneymap-server install
expect_version "$old_version"
expect_program /usr/lib/moneymap/moneymap-server
key=$(sha256sum "$data/server-key.pem")

step "Open the desktop app"
sudo DEBIAN_FRONTEND=noninteractive apt-get install --yes xvfb
xvfb-run --auto-servernum moneymap-server-desktop &
app=$!
# The app has this once its window shows a page. It can take a minute, because GTK waits for a desktop that GitHub's
# computers don't have. The system cuts off names after 15 characters.
for _ in $(seq 120); do
  if pgrep --exact WebKitWebProces >/dev/null && [ -e "$cache" ]; then break; fi
  sleep 1
done
pgrep --exact WebKitWebProces >/dev/null || fail "the desktop app didn't show its page"
[ -e "$cache" ] || fail "the desktop app keeps its cache somewhere else"
kill -0 "$app" || fail "the desktop app closed by itself"
# xvfb-run doesn't pass signals on, but ends by itself when the app does.
pkill -KILL -f '^moneymap-server-desktop$' || fail "the desktop app wasn't running"
timeout 30 tail --pid="$app" -f /dev/null || fail "the desktop app didn't close"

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

step "Switch from the copy that the install command makes"
cp /usr/lib/moneymap/moneymap-server /tmp/moneymap-server
/tmp/moneymap-server install
expect_program "$HOME/.local/bin/moneymap-server"
mkdir -p "$data/updater/mine" "$data/update"
"$HOME/.local/bin/moneymap-server" backup folder "$data/updater/mine"
mkdir -p "$data/update/new" "$data/update/old"
touch "$data/update/new/server.tar.gz" "$data/update/old/server.tar.gz"
printf '%s\n' '{"requestId":"20d9b470-5178-42fa-a796-1c07e1a3aa56","phase":"installing","package":"server.tar.gz"}' >"$data/updater/state.json"
printf '%s\n' '{"id":"20d9b470-5178-42fa-a796-1c07e1a3aa56"}' >"$data/update/request.json"
/usr/lib/moneymap/moneymap-server install
expect_program /usr/lib/moneymap/moneymap-server
[ ! -e "$data/updater/state.json" ] && [ ! -e "$data/update/request.json" ] || fail "switching left an update pending"
[ ! -e "$data/update/new/server.tar.gz" ] && [ ! -e "$data/update/old/server.tar.gz" ] || fail "switching left old downloads"
[ -s "$data/updater/mine/About these MoneyMap backups.txt" ] || fail "switching removed a chosen backup folder"
moneymap-server backup folder standard
[ ! -e "$HOME/.local/bin/moneymap-server" ] || fail "terminals would still find the old copy"
[ "$(sha256sum "$data/server-key.pem")" = "$key" ] || fail "switching replaced the records"

step "Remove it with everything it left"
moneymap-server uninstall --delete-data --yes
sudo apt-get purge --yes moneymap-server
left=$(sudo find / -xdev \( -path /proc -o -path /sys -o -path "$PWD" -o -path /tmp -o -path "$HOME/work" \) -prune -o \
  \( -name '*moneymap-server*' -o -name "$app_id*" -o -path "$data*" \) -print) || true
[ -z "$left" ] || fail "these are still there: $left"
echo "Everything passed."
