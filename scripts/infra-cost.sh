#!/bin/sh
# Usage: pnpm cost:infra [base commit or branch]
# Prints the monthly cost of the resources in infra/ and, with a base, what changed. It uses no AWS account.
set -eu
cd "$(dirname "$0")/.."
root=$(pwd)

sh scripts/build.sh >&2
if [ $# -eq 0 ]; then exec node cost/infra.ts "$root"; fi

# Inside dist/, so that Git ignores it, the next build deletes it and it finds node_modules.
mkdir -p dist/base/dist
git archive -o dist/base.tar "$1" infra
tar -xf dist/base.tar -C dist/base
# The program needs a package to run. Its content does not change the cost.
cp dist/lambda.zip dist/base/dist/
exec node cost/infra.ts "$root" "$root/dist/base"
