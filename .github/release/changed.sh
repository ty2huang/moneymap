#!/usr/bin/env bash
# Prints whether something that goes into a part of MoneyMap changed between two commits, as "true" or "false":
# changed.sh <server, web or app> <before> <after> [other paths that count too]
# The web app and the cloud are one part, because one Worker has both. Needs the git history.
set -euo pipefail
cd "$(dirname "$0")/../.."

part=$1 before=$2 after=$3
case $part in
  server)
    paths=(
      apps/server packages/contract packages/client/{package.json,src/backups,src/lib,src/look,src/data/refusals.ts}
      ':(glob)installers/*.'{sh,ps1} installers/{linux,windows}
      apps/web/{package.json,src/ui,src/styles/{base,overlays}.css,src/app/{household,undoText}.ts}
      package.json pnpm-{lock,workspace}.yaml tsconfig.base.json
      .node-version apps/cloud/deployments.ts apps/cloud/scripts/findAddress.ts
    )
    ;;
  web)
    paths=(
      apps/{web,cloud} packages/{client,contract} package.json pnpm-{lock,workspace}.yaml turbo.json tsconfig.base.json
      .node-version .github/actions/{build-cloud,deploy}
    )
    ;;
  app)
    paths=(
      apps/mobile packages/{client,contract} package.json pnpm-{lock,workspace}.yaml tsconfig.base.json .node-version
      apps/cloud/deployments.ts apps/cloud/scripts/findAddress.ts .github/actions/phone-app
    )
    ;;
  *)
    echo "There's no part called $part" >&2
    exit 1
    ;;
esac

status=0
git diff --quiet "$before" "$after" -- "${paths[@]}" "${@:4}" ':!*.md' ':!*_test.go' ':!*.test.ts' ':!*.test.tsx' || status=$?
case $status in
  0) echo false ;;
  1) echo true ;;
  *) exit "$status" ;;
esac
