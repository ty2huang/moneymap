#!/usr/bin/env bash
# Installs, updates and uninstalls MoneyMap Server for real, for the person who runs it:
#   linux.sh <folder with a release> <its version> <folder with a newer one> <its version>
set -euo pipefail

old=$(cd "$1" && pwd) old_version=$2 new=$(cd "$3" && pwd) new_version=$4
data=$HOME/.local/share/moneymap
program=$HOME/.local/bin/moneymap-server
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
work=$(mktemp -d)

fail() {
  echo "FAILED: $1" >&2
  systemctl --user status moneymap-server >&2 || true
  journalctl --user -u moneymap-server -n 50 --no-pager >&2 || true
  exit 1
}
step() { echo "== $1"; }

install_from() { MONEYMAP_DOWNLOADS=file://$1 sh "$1/install.sh"; }
pid() { systemctl --user show moneymap-server --property=MainPID --value; }
expect_version() {
  local got
  got=$(curl -fsS http://127.0.0.1:47821/healthz | jq -r .version)
  [ "$got" = "$1" ] || fail "the running server is version $got, not $1"
  [ "$("$program" version)" = "$1" ] || fail "the installed program isn't version $1"
}

step "Install"
install_from "$old"
expect_version "$old_version"
[ "$(stat -c %a "$data")" = 700 ] || fail "other accounts can open the records"
[ "$(systemctl --user is-enabled moneymap-server)" = enabled ] || fail "it won't start with the computer"
[ "$(loginctl show-user "$(id -u)" --property=Linger --value)" = yes ] || fail "it won't run while nobody is signed in"
[ "$(curl -fsS http://127.0.0.1:47821/api/setup | jq .paired)" = false ] || fail "it isn't ready to be paired"
key=$(sha256sum "$data/server-key.pem")

step "Choose where backups go"
backups=$work/backups
mkdir -m 700 "$backups"
"$program" backup folder "$backups"
[ -s "$backups/About these MoneyMap backups.txt" ] || fail "it didn't use the folder"
"$program" backup schedule friday 22

step "Restart after a crash"
before=$(pid)
kill -9 "$before"
for _ in $(seq 30); do
  curl -fsS http://127.0.0.1:47821/healthz >/dev/null 2>&1 && [ "$(pid)" != "$before" ] && break
  sleep 1
done
expect_version "$old_version"

step "Stop and start"
"$program" stop
# Longer than systemd waits before it restarts a server that crashed.
sleep 8
if curl -fsS http://127.0.0.1:47821/healthz 2>/dev/null; then fail "it didn't stay stopped"; fi
if said=$("$program" status 2>&1); then fail "a stopped server has a status"; fi
[[ $said == *"moneymap-server start"* ]] || fail "it didn't say how to start it: $said"
"$program" start
expect_version "$old_version"

step "Refuse a damaged download"
cp -R "$new" "$work/damaged"
for file in "$work"/damaged/*.tar.gz; do echo damaged >>"$file"; done
if install_from "$work/damaged"; then fail "it installed a damaged download"; fi
expect_version "$old_version"

step "Update"
install_from "$new"
expect_version "$new_version"
[ "$(sha256sum "$data/server-key.pem")" = "$key" ] || fail "the update lost the server's key"
grep -q "$backups" "$data/backup-settings.json" || fail "the update lost the backup folder"

step "Uninstall with the installed program"
"$program" uninstall
[ ! -e "$program" ] || fail "the program is still there"
if systemctl --user cat moneymap-server >/dev/null 2>&1; then fail "the service is still there"; fi
if curl -fsS http://127.0.0.1:47821/healthz 2>/dev/null; then fail "the server is still running"; fi
[ "$(sha256sum "$data/server-key.pem")" = "$key" ] || fail "uninstalling removed the records"

step "Install again, with the records that were kept"
install_from "$new"
expect_version "$new_version"
[ "$(sha256sum "$data/server-key.pem")" = "$key" ] || fail "installing again replaced the records"
"$program" uninstall
echo "Everything passed."
