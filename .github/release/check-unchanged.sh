#!/usr/bin/env bash
# Fails if another release published something since plan.sh ran. Re-running only the jobs that failed doesn't repeat the
# tests, and can be long after them. PUBLISHED is what there was then, and VERSION and COMMIT are what this one publishes.
# With NEEDS_WEB=true, this release's web app has to be online already.
set -euo pipefail

now=$("$(dirname "$0")/published.sh")
while read -r before && read -r current <&3; do
  part=${before%% *}
  case $part in
    server) own="v$VERSION $COMMIT" ;;
    # The * is for any record, because this release makes a new one.
    web) own="$COMMIT * $VERSION" ;;
    tables) own=$COMMIT ;;
    app) own="$VERSION $COMMIT" ;;
  esac
  # shellcheck disable=SC2053
  [[ $current != "$part "$own ]] || continue
  # An upload that failed halfway leaves no app.
  [[ $current != app ]] || continue
  if [[ $current != "$before" || ($part == web && ${NEEDS_WEB:-} == true) ]]; then
    echo "::error::Something else was released since the tests ($current). Start a new release instead."
    exit 1
  fi
done <<<"$PUBLISHED" 3<<<"$now"
