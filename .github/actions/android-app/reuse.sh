#!/usr/bin/env bash
# Most changes to the app are to its TypeScript, which is one file in it, so they don't need Gradle: a kept app gets the
# new file.
#   reuse.sh key          names everything else that the app is made of
#   reuse.sh keep KEPT    keeps the app that Gradle just built
#   reuse.sh renew KEPT   makes a kept app the one that Gradle would build now, if it can, and then gives it as "app"
set -euo pipefail
cd "$(dirname "$0")/../../.."

android=apps/mobile/android/app
app=$android/build/outputs/apk/release/app-release.apk
code=assets/index.android.bundle

# Gradle makes resources of the images that the TypeScript uses.
images() {
  (cd "$1" && find . -type f -exec sha256sum {} + | sort -k 2)
}

# Bundles the TypeScript as Gradle does, see its task createBundleReleaseJsAndAssets.
bundle() {
  mkdir "$1/assets" "$1/images"
  (
    cd apps/mobile
    pnpm exec expo export:embed --platform android --dev false --reset-cache --minify false --entry-file index.ts \
      --bundle-output "$1/index.android.bundle" --sourcemap-output "$1/index.android.bundle.packager.map" \
      --assets-dest "$1/images"
    react_native=$(node --print "require.resolve('react-native/package.json')")
    hermes=$(node --print "require.resolve('hermes-compiler/package.json', { paths: ['$react_native'] })")
    "$(dirname "$hermes")/hermesc/linux64-bin/hermesc" -w -emit-binary -out "$1/$code" "$1/index.android.bundle" \
      -O -output-source-map
  )
}

made=$(mktemp -d)
case "$1" in
  key)
    # Names what is only for the TypeScript, not the rest, so that something new means a full build.
    {
      git ls-files --stage -- ':(glob)*' .github/actions/android-app apps/mobile apps/web/VERSION patches \
        ':!apps/mobile/src' ':!apps/mobile/index.ts' ':(exclude,glob)**/*.md'
      env | sed -n /^MONEYMAP_/p | sort
    } | sha256sum | cut -d ' ' -f 1
    ;;
  keep)
    bundle "$made"
    # Otherwise the kept app would become another one than Gradle builds.
    unzip -p "$app" "$code" | cmp - "$made/$code"
    images "$android/build/generated/res/react/release" | diff - <(images "$made/images")
    mkdir -p "$2"
    images "$made/images" >"$2/images"
    cp "$app" "$android/debug.keystore" "$2"
    ;;
  renew)
    kept=$(realpath "$2")
    bundle "$made"
    if ! diff "$kept/images" <(images "$made/images"); then
      echo "The app needs other images now, which takes Gradle"
      exit
    fi
    tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -n 1)
    cp "$kept/app-release.apk" "$made/app.apk"
    # Android reads it from inside the app, so it isn't compressed.
    (cd "$made" && zip -0 app.apk "$code")
    mkdir -p "$(dirname "$app")"
    "$tools/zipalign" -f -P 16 4 "$made/app.apk" "$app"
    "$tools/apksigner" sign --v1-signing-enabled false --ks "$kept/debug.keystore" --ks-pass pass:android "$app"
    unzip -p "$app" "$code" | cmp - "$made/$code"
    echo "app=$app" >>"${GITHUB_OUTPUT:-/dev/null}"
    ;;
esac
