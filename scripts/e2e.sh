#!/bin/sh
# Usage: pnpm test:e2e
# Starts Floci, deploys the stack with Pulumi, sends real HTTP requests to it and removes everything.
set -eu
cd "$(dirname "$0")/.."
root=$(pwd)

# scripts/pulumi.sh finds Floci by its folder, so there can only be one here.
if [ -n "$(docker ps -q --filter label=com.docker.compose.service=floci \
  --filter "label=com.docker.compose.project.working_dir=$root")" ]; then
  echo 'Floci is already running in this worktree. Destroy the stack and run: docker compose down' >&2
  exit 1
fi

# Compose acts by project name, and another checkout can have the same folder name: never touch its Floci.
export COMPOSE_PROJECT_NAME="cheapest-backend-e2e-$$"
# Any free port, and a state of its own: the run neither reads nor changes the state in .pulumi-state/.
export FLOCI_PORT=0
PULUMI_LOCAL_STATE_DIR=$(mktemp -d)
export PULUMI_LOCAL_STATE_DIR

cleanup() {
  status=$?
  trap - EXIT
  trap '' HUP INT QUIT PIPE TERM
  if [ "$status" -ne 0 ]; then docker compose logs --no-color --tail 100 floci >&2 || true; fi
  # Only Docker, so that it also works when Floci crashed or hangs. Kill Floci first, so that it starts no more Lambda
  # containers, and then remove the ones it leaves.
  docker compose kill floci || true
  for id in $(docker ps -aq --filter "name=floci-aws-$COMPOSE_PROJECT_NAME-"); do
    docker rm -f "$id" || status=1
  done
  docker compose down || status=1
  rm -rf "$PULUMI_LOCAL_STATE_DIR"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' HUP INT QUIT PIPE TERM

docker compose up -d --wait --wait-timeout 120
sh scripts/pulumi.sh local-floci up --yes --skip-preview
GRAPHQL_URL=$(sh scripts/pulumi.sh local-floci stack output graphqlUrl)
export GRAPHQL_URL
node --test e2e/graphql.ts
sh scripts/pulumi.sh local-floci destroy --yes --skip-preview
