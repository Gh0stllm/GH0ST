#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Run npm ci in the parent project first. The pinned bundler can be supplied by ESBUILD.
if [ -n "${ESBUILD:-}" ]; then
  "$ESBUILD" web/guard.js web/key-worker.js --bundle --minify --legal-comments=eof --platform=browser --format=iife --target=es2022 --outdir=site
else
  npx --yes esbuild@0.28.1 web/guard.js web/key-worker.js --bundle --minify --legal-comments=eof --platform=browser --format=iife --target=es2022 --outdir=site
fi
