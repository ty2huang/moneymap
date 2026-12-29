#!/usr/bin/env bash
# Fails if another release published something since plan.sh ran. Re-running only the jobs that failed doesn't repeat the
# tests, and can be long after them. PUBLISHED is what there was then, and VERSION and COMMIT are what this one publishes.
set -euo pipefail

now=$("$(dirname "$0")/published.sh")
while read -r before && read -r current <&3; do
  part=${before%% *}
  case $part in
    server) own="v$VERSION" ;;
    web) own=$COMMIT ;;
    app) own="$VERSION $COMMIT" ;;
  esac
  if [[ $current != "$before" && $current != "$part $own" ]]; then
    echo "::error::Something else was released since the tests ($current). Start a new release instead."
    exit 1
  fi
done <<<"$PUBLISHED" 3<<<"$now"
