#!/usr/bin/env bash
# Builds the package with the server and its desktop app, on the kind of computer it's for:
#   build-deb.sh <version> <moneymap-server> <moneymap-server-desktop> <the .deb to write>
set -euo pipefail

version=$1 server=$(realpath "$2") desktop=$(realpath "$3") deb=$(realpath "$4")
here=$(cd "$(dirname "$0")" && pwd)
packaging=$here/../../apps/server/desktop/packaging
app=io.github.ty2huang.moneymap.server
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
root=$work/package
chmod 755 "$work"
umask 022

install -D "$server" "$root/usr/lib/moneymap/moneymap-server"
install -D "$desktop" "$root/usr/lib/moneymap/moneymap-server-desktop"
mkdir -p "$root/usr/bin"
ln -s ../lib/moneymap/moneymap-server ../lib/moneymap/moneymap-server-desktop "$root/usr/bin/"
install -Dm644 "$here/moneymap-server-updater.service" "$here/moneymap-server-updater.socket" -t "$root/usr/lib/systemd/system"
install -Dm644 "$packaging/$app.desktop" -t "$root/usr/share/applications"
install -Dm644 "$packaging/icon.svg" "$root/usr/share/icons/hicolor/scalable/apps/$app.svg"
install -Dm644 "$packaging/icon.png" "$root/usr/share/icons/hicolor/512x512/apps/$app.png"

# dpkg-shlibdeps reads the libraries that the app was linked with, and wants a source package's folder.
mkdir "$work/debian"
printf 'Source: moneymap-server\n\nPackage: moneymap-server\nArchitecture: any\n' >"$work/debian/control"
libraries=$(cd "$work" && dpkg-shlibdeps -O "$root/usr/lib/moneymap/moneymap-server-desktop" | sed -n 's/^shlibs:Depends=//p')
[ -n "$libraries" ] || { echo "The desktop app's libraries weren't found" >&2; exit 1; }

install -D "$here/postinst" "$here/prerm" "$here/postrm" -t "$root/DEBIAN"
cat >"$root/DEBIAN/control" <<EOF
Package: moneymap-server
Version: $version
Architecture: $(dpkg --print-architecture)
Maintainer: MoneyMap <ty2huang@users.noreply.github.com>
Installed-Size: $(du -k -s "$root/usr" | cut -f1)
Depends: $libraries, systemd, dbus-user-session, ca-certificates
Section: utils
Priority: optional
Homepage: https://github.com/ty2huang/moneymap
Description: Keeps your household's MoneyMap records on this computer
 Runs in the background and lets your household reach its records from anywhere.
 Includes a desktop app for pairing and backups.
EOF
dpkg-deb --root-owner-group --build "$root" "$deb"
