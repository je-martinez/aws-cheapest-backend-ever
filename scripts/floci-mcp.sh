#!/bin/sh
# Started by the coding agents (.mcp.json, .codex/config.toml): the read-only Floci MCP server, for this worktree's Floci.
set -eu
cd "$(dirname "$0")/.."

# Floci may still be stopped when the agent starts, so take the port from Compose, which reads .env.
config=$(docker compose config --format json)
port=$(printf %s "$config" | node -p 'JSON.parse(require("node:fs").readFileSync(0)).services.floci.ports[0].published')

# Without its own port in .env, this worktree would read the Floci of another one.
# Assigned first, because `set -e` ignores a failure inside `for`.
ids=$(docker ps -q --filter "publish=$port")
for id in $ids; do
  owner=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id")
  if [ "$owner" != "$(pwd)" ]; then
    echo "Port $port belongs to ${owner:-another container}. Set another FLOCI_PORT in .env" >&2
    exit 1
  fi
done

# An empty environment and no AWS files, so that the package's AWS SDK finds no profile or credentials of this machine.
exec env -i PATH="$PATH" HOME="$HOME" AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null \
  FLOCI_CLOUD=aws FLOCI_MCP_READ_ONLY=true FLOCI_ENDPOINT="http://127.0.0.1:$port" npx -y @floci/mcp@0.12.0
