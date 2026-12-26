#!/usr/bin/env bash
# Builds the package with the server and its desktop app, on the kind of computer it's for:
#   build-deb.sh <version> <moneymap-server> <moneymap-server-desktop> <folder>
# A version like 1.2.3-staging.4 makes it the one for MoneyMap Server (Staging), which can be installed beside the real one.
set -euo pipefail

version=$1 server=$(realpath "$2") desktop=$(realpath "$3")
mkdir -p "$4"
out=$(cd "$4" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
packaging=$here/../../apps/server/desktop/packaging
# These are also in apps/server/internal/edition.
title="MoneyMap Server" command=moneymap-server folder=moneymap app=io.github.ty2huang.moneymap.server icons=$packaging
if [[ $version == *-staging.* ]]; then
  title+=" (Staging)" command+=-staging folder+=-staging app+=.staging icons+=/staging
fi
architecture=$(dpkg --print-architecture)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
root=$work/package
chmod 755 "$work"
umask 022

fill_in() { # <template> <mode> <file to write>
  mkdir -p "$(dirname "$3")"
  sed "s|@TITLE@|$title|g; s|@COMMAND@|$command|g; s|@FOLDER@|$folder|g; s|@APP@|$app|g" "$1" >"$3"
  chmod "$2" "$3"
}

install -D "$server" "$root/usr/lib/$folder/$command"
install -D "$desktop" "$root/usr/lib/$folder/$command-desktop"
mkdir -p "$root/usr/bin"
ln -s "../lib/$folder/$command" "../lib/$folder/$command-desktop" "$root/usr/bin/"
for unit in service socket; do
  fill_in "$here/updater.$unit" 644 "$root/usr/lib/systemd/system/$command-updater.$unit"
done
fill_in "$here/apparmor" 644 "$root/etc/apparmor.d/$command-desktop"
fill_in "$packaging/app.desktop" 644 "$root/usr/share/applications/$app.desktop"
install -Dm644 "$icons/icon.svg" "$root/usr/share/icons/hicolor/scalable/apps/$app.svg"
install -Dm644 "$icons/icon.png" "$root/usr/share/icons/hicolor/512x512/apps/$app.png"

# dpkg-shlibdeps reads the libraries that the app was linked with, and wants a source package's folder.
mkdir "$work/debian"
printf 'Source: %s\n\nPackage: %s\nArchitecture: any\n' "$command" "$command" >"$work/debian/control"
libraries=$(cd "$work" && dpkg-shlibdeps -O "$root/usr/lib/$folder/$command-desktop" | sed -n 's/^shlibs:Depends=//p')
[ -n "$libraries" ] || { echo "The desktop app's libraries weren't found" >&2; exit 1; }

for script in postinst prerm postrm; do fill_in "$here/$script" 755 "$root/DEBIAN/$script"; done
cat >"$root/DEBIAN/control" <<EOF
Package: $command
Version: $version
Architecture: $architecture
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
dpkg-deb --root-owner-group --build "$root" "$out/$command-linux-$architecture.deb"
