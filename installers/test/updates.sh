#!/usr/bin/env bash
# Has a server update itself, for real, and uninstalls it. Releases with a package are installed with that:
#   updates.sh <folder with the old release> <its version> <folder with the new one> <its version>
#     <folder with one that doesn't start> <its version>
# The old one and the one that doesn't start have to look for updates on port 47950. See publish.sh for the key.
set -euo pipefail

old=$1 old_version=$2 new=$3 new_version=$4 broken=$5 broken_version=$6
publish=$(dirname "$0")/publish.sh
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
served=$(mktemp -d)
architecture=$(dpkg --print-architecture)
package=$old/moneymap-server-linux-$architecture.deb
if [ -e "$package" ]; then
  program=/usr/lib/moneymap/moneymap-server
  updater=(sudo systemctl) state=/var/lib/moneymap-server-updater/state.json
else
  program=$HOME/.local/bin/moneymap-server
  updater=(systemctl --user) state=$HOME/.local/share/moneymap/updater/state.json
fi

fail() {
  echo "FAILED: $1" >&2
  cat "$state" >&2 || true
  journalctl --user -u moneymap-server -u moneymap-server-updater -n 80 --no-pager >&2 || true
  sudo journalctl -u moneymap-server-updater -n 80 --no-pager >&2 || true
  exit 1
}
step() { echo "== $1"; }

running_version() { curl -fsS http://127.0.0.1:47821/healthz 2>/dev/null | jq -r .version || true; }
expect_version() {
  [ "$(running_version)" = "$1" ] || fail "the running server is version $(running_version), not $1"
  [ "$("$program" version)" = "$1" ] || fail "the installed program isn't version $1"
}
wait_for_phase() {
  for _ in $(seq 600); do
    [ "$(jq -r .phase "$state" 2>/dev/null)" = "$1" ] && return
    sleep 0.5
  done
  fail "the updater never got to \"$1\""
}

kill_updater() {
  "${updater[@]}" kill --signal=KILL moneymap-server-updater
  # systemd ignores a start until it has noticed that the updater is gone.
  while "${updater[@]}" is-active --quiet moneymap-server-updater; do sleep 0.1; done
}

step "Install"
if [ -e "$package" ]; then
  sudo DEBIAN_FRONTEND=noninteractive apt-get install --yes --allow-downgrades "$(realpath "$package")"
  "$program" install
else
  tar -xzf "$old/moneymap-server-linux-$architecture.tar.gz" -C "$served"
  "$served/moneymap-server" install
fi

"$publish" "$old" "$old_version" "$served"
python3 -m http.server 47950 --bind 127.0.0.1 --directory "$served" >/dev/null 2>&1 &
trap 'kill %1' EXIT
curl -fsS --retry 20 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:47950/
expect_version "$old_version"

step "Stay on the newest version"
said=$("$program" update)
echo "$said"
[[ $said == *"is the newest"* ]] || fail "it found another version"

step "Refuse a release that was changed"
"$publish" "$new" "$new_version" "$served"
for file in "$served/download/v$new_version"/moneymap-server-linux-*; do echo changed >>"$file"; done
if "$program" update; then fail "it installed a changed release"; fi
expect_version "$old_version"

step "Go back when the new version doesn't start"
if [ -e "$package" ]; then
  # Another package manager is busy at first, such as the computer's own updates.
  sudo python3 -c 'import fcntl, time; file = open("/var/lib/dpkg/lock-frontend", "w"); fcntl.lockf(file, fcntl.LOCK_EX); time.sleep(45)' &
fi
"$publish" "$broken" "$broken_version" "$served"
if "$program" update; then fail "it reported that a broken version works"; fi
wait_for_phase failed
expect_version "$old_version"
"$program" status || true

step "Recover from a power cut during an update"
"$publish" "$new" "$new_version" "$served"
"$program" update &
asking=$!
wait_for_phase installing
kill_updater
kill "$asking" 2>/dev/null || true
if [ -e "$package" ]; then
  # The way the server starts it again, if it's still gone after 10 minutes.
  python3 -c 'import socket; socket.socket(socket.AF_UNIX).connect("/run/moneymap-server-updater.sock")'
  for _ in $(seq 60); do
    [ "$(jq -r .starts "$state")" = 2 ] && break
    sleep 0.5
  done
  [ "$(jq -r .starts "$state")" = 2 ] || fail "the updater didn't go on with the update"
  kill_updater
fi
# The way it starts with the computer.
"${updater[@]}" start moneymap-server-updater
wait_for_phase updated
expect_version "$new_version"
if [ -e "$package" ]; then
  broken_packages=$(sudo dpkg --audit)
  [ -z "$broken_packages" ] || fail "$broken_packages"
fi

step "Uninstall"
if [ -e "$package" ]; then sudo apt-get remove --yes moneymap-server; else "$program" uninstall; fi
if "${updater[@]}" cat moneymap-server-updater >/dev/null 2>&1; then fail "the updater is still there"; fi
[ -z "$(running_version)" ] || fail "the server is still running"
echo "Everything passed."
