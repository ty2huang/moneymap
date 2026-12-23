#!/usr/bin/env bash
# Has an installed server update itself, for real. It has to be the old version, built to look for updates on port 47950:
#   updates.sh <folder with the old release> <its version> <folder with the new one> <its version>
#     <folder with one that doesn't start> <its version>
set -euo pipefail

old=$1 old_version=$2 new=$3 new_version=$4 broken=$5 broken_version=$6
publish=$(dirname "$0")/publish.sh
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
served=$(mktemp -d)
program=$(systemctl --user show moneymap-server --property=ExecStart | sed -n 's/.*path=\([^ ;]*\).*/\1/p')
case $program in
  /usr/*) updater=(sudo systemctl) state=/var/lib/moneymap-server-updater/state.json ;;
  *) updater=(systemctl --user) state=$HOME/.local/share/moneymap/updater/state.json ;;
esac

fail() {
  echo "FAILED: $1" >&2
  cat "$state" >&2 || true
  journalctl --user -u moneymap-server -u moneymap-server-updater -n 80 --no-pager >&2 || true
  sudo journalctl -u moneymap-server-updater -n 80 --no-pager >&2 || true
  exit 1
}
step() { echo "== $1"; }

running_version() { curl -fsS http://127.0.0.1:47821/healthz 2>/dev/null | jq -r .version; }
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

"$publish" "$old" "$old_version" "$served"
python3 -m http.server 47950 --bind 127.0.0.1 --directory "$served" >/dev/null 2>&1 &
trap 'kill %1' EXIT
expect_version "$old_version"

step "Stay on the newest version"
"$program" update | tee /dev/stderr | grep -q "is the newest" || fail "it found another version"

step "Refuse a release that was changed"
"$publish" "$new" "$new_version" "$served"
for file in "$served/download/v$new_version"/moneymap-server-linux-*; do echo changed >>"$file"; done
if "$program" update; then fail "it installed a changed release"; fi
expect_version "$old_version"

step "Go back when the new version doesn't start"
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
"${updater[@]}" kill --signal=KILL moneymap-server-updater
kill "$asking" 2>/dev/null || true
# The way it starts with the computer.
"${updater[@]}" start moneymap-server-updater
for _ in $(seq 800); do
  phase=$(jq -r .phase "$state")
  [ "$phase" = updated ] || [ "$phase" = failed ] && break
  sleep 0.5
done
case $phase in
  updated) expect_version "$new_version" ;;
  failed) expect_version "$old_version" ;;
  *) fail "it didn't finish" ;;
esac
echo "It ended as $phase."

if [ "$phase" = failed ]; then
  step "Update"
  "$program" update
  wait_for_phase updated
  expect_version "$new_version"
fi
echo "Updates passed."
