#!/bin/sh
# Builds dist/index.mjs and dist/lambda.zip. The Lambda handler is `index.handler`.
set -eu

rm -rf dist
# The adapter is CommonJS and calls require(), which does not exist in ESM.
esbuild src/index.ts --bundle --minify --platform=node --target=node24 --format=esm \
  --outfile=dist/index.mjs --log-level=warning \
  --banner:js='import{createRequire}from"node:module";const require=createRequire(import.meta.url);'

# Fixed mode, date and time zone, so that the same code always gives the same ZIP.
cd dist
export TZ=UTC
chmod 644 index.mjs
touch -t 202001010000 index.mjs
zip -qX lambda.zip index.mjs
wc -c index.mjs lambda.zip
