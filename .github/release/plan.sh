#!/usr/bin/env bash
# Finds out what a release of the checked out commit has to publish, as outputs for GitHub: VERSION=1.2.3 plan.sh
# A part whose code is the same as what's in production is left out, unless EVERYTHING is "true". Fails if the version
# isn't newer than what was released, or the commit is older. Needs all of the git history with its tags.
set -euo pipefail
cd "$(dirname "$0")/../.."

fail() {
  echo "::error::$1"
  exit 1
}

# The same as IsVersion in apps/server/internal/release, or servers wouldn't install it.
number='(0|[1-9][0-9]{0,8})'
[[ $VERSION =~ ^$number\.$number\.$number$ ]] || fail "$VERSION isn't a version like 1.2.3"

commit=$(git rev-parse HEAD)
published=$(.github/release/published.sh)
{
  read -r _ server_tag server
  read -r _ web _ web_state _
  read -r _ tables
  read -r _ app_version app
} <<<"$published"
previous=$(git tag --list | grep --extended-regexp "^v$number\.$number\.$number$" | sort --version-sort | tail -n 1)

# A release that failed before the end has no tag, but can have published some of its parts.
web_versions=$(gh api --paginate "repos/$GH_REPO/deployments?environment=web-app&per_page=100" --jq '.[].description // ""')
for released in ${previous#v} $web_versions $app_version; do
  printf '%s\n' "$released" "$VERSION" | sort --check=silent --unique --version-sort ||
    fail "$VERSION isn't newer than $released, which was already released."
done

# After going back, what's online is older than what was released.
if [[ -n $tables && $tables != "$commit" ]] && git merge-base --is-ancestor "$commit" "$tables"; then
  fail "A newer commit was already released, $tables."
fi

parts=() summary=()
add() {
  local part=$1 title=$2 released=$3 label=$4 uncertain=${5:-} changed=true
  if [[ -n $released ]]; then
    if [[ $released != "$commit" ]] && git merge-base --is-ancestor "$commit" "$released"; then
      fail "$title: already released from a newer commit, $released."
    fi
    changed=$(.github/release/changed.sh "$part" "$released" "$commit")
  fi
  if [[ $changed == true || -n $uncertain || $EVERYTHING == true ]]; then
    parts+=("$part")
    summary+=("- **$title:** published${label:+, in place of $label}")
  else
    summary+=("- **$title:** left out, because $label has the same code")
  fi
}
add server "The server" "$server" "$server_tag"
# If a deploy didn't finish, it isn't known what's online.
add web "The web app and the cloud" "$web" "${web:+\`${web:0:7}\`}" "$([[ -z $web || $web_state == success ]] || echo true)"
add app "The Android app" "$app" "$app_version"
((${#parts[@]})) || fail "Nothing changed since the last release, so there's nothing to publish."

if [[ " ${parts[*]} " == *" app "* ]] &&
  ! grep --quiet --ignore-case --extended-regexp '([0-9a-f]{2}:){31}[0-9a-f]{2}' <<<"$ANDROID_CERTIFICATE"; then
  fail "The variable ANDROID_CERTIFICATE has no SHA-256 fingerprint. See \"The signing key\" in apps/mobile/README.md."
fi

for part in "${parts[@]}"; do echo "$part=true"; done >>"$GITHUB_OUTPUT"
{
  echo "version=$VERSION"
  echo "previous=$previous"
  echo "published<<END"
  echo "$published"
  echo "END"
} >>"$GITHUB_OUTPUT"
{
  printf '## MoneyMap %s\n\n' "$VERSION"
  printf '%s\n' "${summary[@]}"
  printf '\nNew since %s:\n\n' "$previous"
  git log --format='- %s' "$previous..HEAD"
} >>"$GITHUB_STEP_SUMMARY"
