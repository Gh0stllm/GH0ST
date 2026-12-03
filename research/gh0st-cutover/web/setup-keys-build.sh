#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
build(){
  if [ -n "${ESBUILD:-}" ]; then "$ESBUILD" "$@"; else npx --yes esbuild@0.28.1 "$@"; fi
}
build web/setup-keys-entry.js --bundle --minify --legal-comments=eof --platform=browser --format=esm --target=es2022 --outfile=site/setup-keys.js
build setup/keys-worker.mjs --bundle --minify --legal-comments=eof --platform=browser --format=esm --target=es2022 --outfile=site/setup-keys-worker.js
