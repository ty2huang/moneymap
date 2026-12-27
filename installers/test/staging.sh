#!/usr/bin/env bash
# Installs MoneyMap Server (Staging) beside the real server, for real, and checks that neither changes the other:
#   staging.sh <folder with the real package> <folder with a staging build> <its version> <folder with a newer one> <its version>
# They all have to look for updates on port 47950. See publish.sh for the key.
set -euo pipefail
shopt -s inherit_errexit

real=$1 old=$2 old_version=$3 new=$4 new_version=$5
publish=$(dirname "$0")/publish.sh
architecture=$(dpkg --print-architecture)
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
served=$(mktemp -d)

# A server's command, folder, port and app ID.
real_server=(moneymap-server moneymap 47821 io.github.ty2huang.moneymap.server)
staging=(moneymap-server-staging moneymap-staging 47824 io.github.ty2huang.moneymap.server.staging)

fail() {
  echo "FAILED: $1" >&2
  sudo cat /var/lib/moneymap-server-staging-updater/state.json >&2 || true
  journalctl --user -u moneymap-server -u moneymap-server-staging -n 80 --no-pager >&2 || true
  sudo journalctl -u moneymap-server-updater -u moneymap-server-staging-updater -n 80 --no-pager >&2 || true
  exit 1
}
step() { echo "== $1"; }

install_package() { # <folder> <command>
  sudo DEBIAN_FRONTEND=noninteractive apt-get install --yes "$(realpath "$1/$2-linux-$architecture.deb")"
  "$2" install
}
remove_package() { # <command>
  sudo apt-get remove --yes "$1"
  if systemctl --user is-enabled --quiet "$1"; then fail "$1 is still turned on"; fi
  for unit in "$1-updater.service" "$1-updater.socket"; do
    if systemctl cat "$unit" >/dev/null 2>&1; then fail "$unit is still there"; fi
  done
}
running_version() { curl -fsS --max-time 3 "http://127.0.0.1:$1/healthz" 2>/dev/null | jq -r .version || true; }
expect_version() { # <port> <version>
  [ "$(running_version "$1")" = "$2" ] || fail "the server on port $1 is version $(running_version "$1"), not $2"
}
key_of() { sha256sum "$HOME/.local/share/$1/server-key.pem"; }

# Everything about a server that the other one could change.
everything() { # <command> <folder> <port> <app ID>
  # The process only stays the same if nothing restarted the server.
  systemctl --user show "$1" --property=MainPID,ExecStart,UnitFileState | sed 's/ ; .*//'
  systemctl show "$1-updater.socket" --property=ActiveState,UnitFileState,Listen
  systemctl show "$1-updater.service" --property=UnitFileState
  sha256sum "/usr/lib/$2"/* "/usr/share/applications/$4.desktop" "/usr/share/icons/hicolor/scalable/apps/$4.svg" \
    "$HOME/.config/systemd/user/$1.service" "$HOME/.local/share/$2/server-key.pem"
  readlink -e "/usr/bin/$1" "/usr/bin/$1-desktop"
  echo "version $(running_version "$3")"
}
expect_unchanged() { # <what everything said before> <the same as everything>
  local now
  now=$(everything "${@:2}")
  [ "$now" = "$1" ] || fail "$2 changed: $(diff <(echo "$1") <(echo "$now"))"
}

app_pid() { pgrep -f "^$1-desktop\$"; }
open_app() { # <command> <how many apps are open then>
  xvfb-run --auto-servernum "$1-desktop" &
  # The app has this once its window shows a page. It can take a minute, because GTK waits for a desktop that GitHub's
  # computers don't have. The system cuts off names after 15 characters.
  for _ in $(seq 120); do
    [ "$(pgrep --count --exact WebKitWebProces || true)" = "$2" ] && break
    sleep 1
  done
  [ "$(pgrep --count --exact WebKitWebProces || true)" = "$2" ] || fail "$1-desktop didn't show its page"
  app_pid "$1" >/dev/null || fail "$1-desktop closed by itself"
}
close_apps() { pkill -KILL -f '^moneymap-server(-staging)?-desktop$' || true; }

step "Install the real server"
sudo DEBIAN_FRONTEND=noninteractive apt-get install --yes xvfb
install_package "$real" moneymap-server
[ -n "$(running_version 47821)" ] || fail "the real server isn't running"
real_before=$(everything "${real_server[@]}")
real_key=$(key_of moneymap)
open_app moneymap-server 1

step "Install the staging one beside it"
"$publish" "$old" "$old_version" "$served"
python3 -m http.server 47950 --bind 127.0.0.1 --directory "$served" >/dev/null 2>&1 &
web=$!
trap 'kill "$web"; close_apps' EXIT
install_package "$old" moneymap-server-staging
expect_version 47824 "$old_version"
expect_unchanged "$real_before" "${real_server[@]}"
# It would close again if it took itself for the real one, because an app only runs once.
open_app moneymap-server-staging 2

step "Wait for it to update itself"
key=$(key_of moneymap-staging)
"$publish" "$new" "$new_version" "$served"
for _ in $(seq 450); do
  [ "$(running_version 47824)" = "$new_version" ] && break
  sleep 2
done
expect_version 47824 "$new_version"
[ "$(moneymap-server-staging version)" = "$new_version" ] || fail "the installed program is another version"
for _ in $(seq 300); do
  phase=$(sudo jq -r .phase /var/lib/moneymap-server-staging-updater/state.json)
  [ "$phase" = updated ] && break
  sleep 1
done
[ "$phase" = updated ] || fail "the updater ended with: $phase"
[ "$(key_of moneymap-staging)" = "$key" ] || fail "the update lost the server's key"
expect_unchanged "$real_before" "${real_server[@]}"

step "Uninstall it, and keep the real one"
remove_package moneymap-server-staging
[ -z "$(running_version 47824)" ] || fail "the staging server is still running"
expect_unchanged "$real_before" "${real_server[@]}"
app_pid moneymap-server >/dev/null || fail "the real server's desktop app was closed"

step "Install it from the command line, and update it"
"$publish" "$old" "$old_version" "$served"
export MONEYMAP_DOWNLOADS=http://127.0.0.1:47950/download/staging
curl -fsSL "$MONEYMAP_DOWNLOADS/install.sh" | sh
program=$HOME/.local/bin/moneymap-server-staging
expect_version 47824 "$old_version"
[ "$(key_of moneymap-staging)" = "$key" ] || fail "installing it another way replaced the records"
"$publish" "$new" "$new_version" "$served"
"$program" update
expect_version 47824 "$new_version"
[ "$("$program" version)" = "$new_version" ] || fail "the installed program is another version"
expect_unchanged "$real_before" "${real_server[@]}"
"$program" uninstall
[ ! -e "$program" ] || fail "the program is still there"
for unit in moneymap-server-staging moneymap-server-staging-updater; do
  if systemctl --user cat "$unit" >/dev/null 2>&1; then fail "$unit is still there"; fi
done
[ -z "$(running_version 47824)" ] || fail "the staging server is still running"
expect_unchanged "$real_before" "${real_server[@]}"

step "Uninstall the real one, and keep staging"
install_package "$new" moneymap-server-staging
[ "$(key_of moneymap-staging)" = "$key" ] || fail "installing again replaced the records"
staging_before=$(everything "${staging[@]}")
remove_package moneymap-server
[ -z "$(running_version 47821)" ] || fail "the real server is still running"
expect_unchanged "$staging_before" "${staging[@]}"

step "Delete everything of the staging one, and keep the real records"
moneymap-server-staging uninstall --delete-data --yes
remove_package moneymap-server-staging
[ ! -e "$HOME/.local/share/moneymap-staging" ] || fail "the staging records are still there"
[ "$(key_of moneymap)" = "$real_key" ] || fail "that changed the real records"
echo "Everything passed."
