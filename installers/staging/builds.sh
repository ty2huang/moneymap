#!/usr/bin/env bash
# Lists the staging builds on GitHub, newest first: the tag and the commit, with a space between.
set -euo pipefail

# The number at the end goes up with every build, whatever is before it.
gh api --paginate "repos/$GH_REPO/releases?per_page=100" --jq \
  '.[] | select(.draft | not) | select(.tag_name | test("^v[0-9.]+-staging\\.[0-9]+$")) | "\(.tag_name) \(.target_commitish)"' |
  sed -E 's/^([^ ]*\.([0-9]+)) /\2 &/' | sort --reverse --numeric-sort | cut -d' ' -f2-
