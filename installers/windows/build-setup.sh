#!/usr/bin/env bash
# Builds the setup program, in Git Bash on Windows with Inno Setup:
#   build-setup.sh <version> <moneymap-server.exe> <moneymap-server-desktop.exe> <folder>
set -euo pipefail

version=$1 server=$(cygpath -aw "$2") desktop=$(cygpath -aw "$3")
mkdir -p "$4"
# Git Bash would turn options that start with one slash into paths.
"/c/Program Files (x86)/Inno Setup 6/ISCC.exe" //Qp "//DVersion=$version" "//DServer=$server" "//DDesktop=$desktop" \
  "//O$(cygpath -aw "$4")" "$(cygpath -aw "$(dirname "$0")/setup.iss")"
