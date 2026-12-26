#!/bin/sh
# Usage: pnpm test:e2e
# Starts Floci, deploys the stack with Pulumi, sends real HTTP requests to it and removes everything.
set -eu
cd "$(dirname "$0")/.."
root=$(pwd)

# The end of this script removes Floci, so never use one that someone is working with.
if [ -n "$(docker ps -q --filter label=com.docker.compose.service=floci \
  --filter "label=com.docker.compose.project.working_dir=$root")" ]; then
  echo 'Floci is already running in this worktree. Destroy the stack and run: docker compose down' >&2
  exit 1
fi

# Any free port, and a state of its own: the run neither reads nor changes the state in .pulumi-state/.
export FLOCI_PORT=0
PULUMI_LOCAL_STATE_DIR=$(mktemp -d)
export PULUMI_LOCAL_STATE_DIR

cleanup() {
  status=$?
  trap - EXIT
  trap '' HUP INT TERM
  if [ "$status" -ne 0 ]; then docker compose logs --no-color --tail 100 floci >&2 || true; fi
  sh scripts/pulumi.sh local-floci destroy --yes --skip-preview || status=1
  docker compose down || status=1
  rm -rf "$PULUMI_LOCAL_STATE_DIR"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM

docker compose up -d --wait --wait-timeout 120
sh scripts/pulumi.sh local-floci up --yes --skip-preview
GRAPHQL_URL=$(sh scripts/pulumi.sh local-floci stack output graphqlUrl)
export GRAPHQL_URL
node --test e2e/graphql.ts
