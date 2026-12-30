#!/usr/bin/env bash
# Prints which web app and cloud can be online in production, the most likely one first:
#   <commit> <number of the record> <its state> <version>
# That's one line with the state "success", unless a deploy after it didn't finish. A version from before releases had
# one has none here. The job needs the permission "deployments".
set -euo pipefail

records=$(gh api --paginate "repos/$GH_REPO/deployments?environment=web-app&per_page=100" --jq \
  '.[] | "\(.sha) \(.id) \(.description // "")"')
while read -r commit id version; do
  [[ -n $id ]] || continue
  state=$(gh api "repos/$GH_REPO/deployments/$id/statuses?per_page=1" --jq '.[].state')
  echo "$commit $id ${state:-pending} $version"
  [[ $state != success ]] || break
done <<<"$records"
