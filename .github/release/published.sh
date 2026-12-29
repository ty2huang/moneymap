#!/usr/bin/env bash
# Prints what's in production now, with a line for each part:
#   server <tag>
#   web <commit>
#   app <version> <commit>
# A part that was never released has nothing after its name. The job needs the permission "deployments".
set -euo pipefail

# GitHub's latest release always has a server, because servers and the download page look for it there.
server=$(gh release view --json tagName --jq .tagName)
web=$(gh api "repos/$GH_REPO/deployments?environment=web-app&per_page=1" --jq '.[].sha')
# Not by its tag, because GitHub answers that with an error if there's no such release.
app=$(gh api --paginate "repos/$GH_REPO/releases?per_page=100" --jq \
  '.[] | select(.tag_name == "android").assets[] | select(.name == "MoneyMap.apk").label // ""
    | capture("^MoneyMap (?<version>\\S+) .* from (?<commit>[0-9a-f]+)$") | "\(.version) \(.commit)"')

printf '%s\n' "server $server" "web $web" "app $app"
