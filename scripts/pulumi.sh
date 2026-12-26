#!/bin/sh
# Usage: pnpm pulumi <local-floci|aws-dev> <pulumi command> [options]
# Runs the pinned Pulumi CLI. The CLI, its plugins and the state all stay inside this worktree.
set -eu

stack=${1:?stack is missing: local-floci or aws-dev}
shift
root=$(cd "$(dirname "$0")/.." && pwd)

state="$root/.pulumi-state"
export PULUMI_HOME="$root/.pulumi" PULUMI_SKIP_UPDATE_CHECK=true
# Otherwise Pulumi runs the language plugin of another installed version, as on GitHub's runners.
export PATH="$PULUMI_HOME/bin:$PATH"

case $stack in
  local-floci)
    # Hide every AWS credential, profile and setting of this machine.
    for var in $(env | sed -n 's/^\(AWS_[A-Za-z0-9_]*\)=.*/\1/p'); do unset "$var"; done
    export AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null AWS_EC2_METADATA_DISABLED=true
    # A service without an explicit endpoint in infra/target.ts must fail instead of calling AWS.
    export AWS_ENDPOINT_URL=http://127.0.0.1:1
    # This stack has no secrets.
    export PULUMI_CONFIG_PASSPHRASE=
    unset PULUMI_CONFIG_PASSPHRASE_FILE
    # Find Floci by the folder it was started from: another worktree can have the same Compose project name.
    floci=$(docker ps -q --filter label=com.docker.compose.service=floci \
      --filter "label=com.docker.compose.project.working_dir=$root")
    address=$(docker port "$floci" 4566 2>/dev/null) || address=
    case $address in
      127.0.0.1:[1-9]*) export FLOCI_ENDPOINT="http://$address" ;;
      *) echo 'Floci is not running in this worktree. Start it with: docker compose up -d --wait' >&2; exit 1 ;;
    esac
    # Without this, destroy and refresh use the endpoint in the state, which can now be another worktree's Floci.
    export PULUMI_RUN_PROGRAM=true
    # scripts/e2e.sh keeps its state apart.
    state=${PULUMI_LOCAL_STATE_DIR:-$state}
    ;;
  aws-dev)
    # import, refresh and destroy do not run the program, so its check in infra/target.ts is not enough.
    if ! printf %s "${AWS_DEV_ACCOUNT_ID:-}" | grep -Eqx '[0-9]{12}'; then
      echo 'aws-dev uses a real AWS account. With approval, set AWS_DEV_ACCOUNT_ID to its account ID' >&2
      exit 1
    fi
    ;;
  *) echo "Unknown stack: $stack" >&2; exit 1 ;;
esac

mkdir -p "$state"
export PULUMI_BACKEND_URL="file://$state"

version=$(node -p 'require("@pulumi/pulumi/package.json").version')
if [ "$("$PULUMI_HOME/bin/pulumi" version 2>/dev/null)" != "v$version" ]; then
  node -e 'require("@pulumi/pulumi/automation").PulumiCommand.install({ root: process.env.PULUMI_HOME })'
fi

pulumi() { "$PULUMI_HOME/bin/pulumi" -C "$root/infra" "$@"; }
pulumi stack select --create "$stack"
pulumi "$@" --stack "$stack"
