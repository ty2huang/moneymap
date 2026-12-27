# Sourced with a version in $version. A version like 1.2.3-staging.4 is of MoneyMap Server (Staging), which can be
# installed beside the real one. Most of these names are also in apps/server/internal/edition.
# shellcheck shell=bash disable=SC2034,SC2154

title="MoneyMap Server" command=moneymap-server folder=moneymap app=io.github.ty2huang.moneymap.server
downloads=https://github.com/ty2huang/moneymap/releases/latest/download
if [[ $version == *-staging.* ]]; then
  title+=" (Staging)" command+=-staging folder+=-staging app+=.staging
  # The release "staging" has the newest build too, but its files are replaced one by one.
  downloads=https://github.com/ty2huang/moneymap/releases/download/v$version
fi

fill_in() { # <template> <mode> <file to write>
  mkdir -p "$(dirname "$3")"
  sed "s|@TITLE@|$title|g; s|@COMMAND@|$command|g; s|@FOLDER@|$folder|g; s|@APP@|$app|g; s|@DOWNLOADS@|$downloads|g" "$1" >"$3"
  chmod "$2" "$3"
}
