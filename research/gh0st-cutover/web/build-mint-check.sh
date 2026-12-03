#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ -n "${ESBUILD:-}" ]; then
  "$ESBUILD" setup/mint-enrollment.mjs --bundle --minify --legal-comments=eof --platform=browser --format=esm --target=es2022 --outfile=site/mint-enrollment.js
else
  npx --yes esbuild@0.28.1 setup/mint-enrollment.mjs --bundle --minify --legal-comments=eof --platform=browser --format=esm --target=es2022 --outfile=site/mint-enrollment.js
fi
