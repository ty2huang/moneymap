#!/usr/bin/env bash
# Deletes all staging builds except the newest 3. A server needs the build that it has to be able to update, so one that
# missed 3 has to be installed again.
set -euo pipefail

"$(dirname "$0")/builds.sh" | tail -n +4 | while read -r tag _; do
  gh release delete "$tag" --cleanup-tag --yes </dev/null
  echo "Deleted $tag"
done
