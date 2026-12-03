#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ -n "${ESBUILD:-}" ]; then
  "$ESBUILD" web/controls-wallet-entry.js --bundle --minify --legal-comments=eof --platform=browser --format=esm --target=es2022 --outfile=site/controls-wallet.js
else
  npx --yes esbuild@0.28.1 web/controls-wallet-entry.js --bundle --minify --legal-comments=eof --platform=browser --format=esm --target=es2022 --outfile=site/controls-wallet.js
fi
