#!/usr/bin/env bash
# Prints what's in production now, with a line for each part:
#   server <tag> <commit>
#   web <commit> <number of the record> <version>
#   tables <commit whose migrations were applied last>
#   app <version> <commit>
# A part that was never released has nothing after its name, and a web app from before releases had one version has no
# version. The job needs the permission "deployments".
set -euo pipefail

# GitHub's latest release always has a server, because servers and the landing page look for it there.
tag=$(gh release view --json tagName --jq .tagName)
server=$(gh api "repos/$GH_REPO/commits/tags/$tag" --jq .sha)
web=$(gh api "repos/$GH_REPO/deployments?environment=web-app&per_page=1" --jq '.[] | "\(.sha) \(.id) \(.description // "")"')
tables=$(gh api "repos/$GH_REPO/deployments?environment=web-app-tables&per_page=1" --jq '.[].sha')
# Not by its tag, because GitHub answers that with an error if there's no such release.
app=$(gh api --paginate "repos/$GH_REPO/releases?per_page=100" --jq \
  '.[] | select(.tag_name == "android").assets[] | select(.name == "MoneyMap.apk" and .state == "uploaded").label // ""
    | capture("^MoneyMap (?<version>\\S+) .* from (?<commit>[0-9a-f]+)$") | "\(.version) \(.commit)"')

printf '%s\n' "server $tag $server" "web $web" "tables $tables" "app $app"
