#!/usr/bin/env bash
# Signs the release edition: sign.sh UNSIGNED SIGNED
# ANDROID_SIGNING_KEY is the key and its certificate, and ANDROID_CERTIFICATE the fingerprint that the certificate has to
# have, because phones refuse an update that's signed with another key. See the README.
set -euo pipefail

unsigned=$1 signed=$2
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -n 1)

# Tools write a fingerprint with or without colons and capitals.
fingerprint() { tr -d : | tr A-F a-f | grep --only-matching --extended-regexp '\b[0-9a-f]{64}\b'; }
if ! expected=$(fingerprint <<<"$ANDROID_CERTIFICATE"); then
  echo "::error::ANDROID_CERTIFICATE has no SHA-256 fingerprint"
  exit 1
fi
if [[ -z $ANDROID_SIGNING_KEY ]]; then
  echo "::error::The secret ANDROID_SIGNING_KEY isn't stored"
  exit 1
fi

openssl pkcs8 -topk8 -nocrypt -outform DER -out "$work/key.pk8" <<<"$ANDROID_SIGNING_KEY"
openssl x509 -out "$work/certificate.pem" <<<"$ANDROID_SIGNING_KEY"
"$tools/zipalign" -P 16 4 "$unsigned" "$work/app.apk"
"$tools/apksigner" sign --key "$work/key.pk8" --cert "$work/certificate.pem" --out "$work/signed.apk" "$work/app.apk"

used=$("$tools/apksigner" verify --print-certs "$work/signed.apk" | grep 'certificate SHA-256' | fingerprint)
if [[ $used != "$expected" ]]; then
  echo "::error::The app was signed with another key than the one of ANDROID_CERTIFICATE: $used"
  exit 1
fi
mv "$work/signed.apk" "$signed"
