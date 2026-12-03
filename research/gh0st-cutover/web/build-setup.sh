#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ -n "${ESBUILD:-}" ]; then
  "$ESBUILD" web/setup-ui-entry.js --bundle --external:./setup-keys.js --minify --legal-comments=eof --platform=browser --format=esm --target=es2022 --outfile=site/setup-ui.js
else
  npx --yes esbuild@0.28.1 web/setup-ui-entry.js --bundle --external:./setup-keys.js --minify --legal-comments=eof --platform=browser --format=esm --target=es2022 --outfile=site/setup-ui.js
fi
