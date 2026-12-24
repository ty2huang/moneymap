#!/usr/bin/env bash
# Deletes staging builds that are over 30 days old, except the newest 20. A server needs the build that it has to be able to
# update, so one that was off for longer and missed that many has to be installed again.
set -euo pipefail

limit=$(date --utc --date='30 days ago' +%FT%TZ)
"$(dirname "$0")/builds.sh" | tail -n +21 | while read -r tag _ published; do
  if [[ $published < $limit ]]; then
    gh release delete "$tag" --cleanup-tag --yes </dev/null
    echo "Deleted $tag"
  fi
done
