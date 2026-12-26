# Floci UI: optional console and MCP server

[Floci UI](https://github.com/floci-io/floci-ui) shows what is inside the local Floci: a web console for people and an MCP
server for coding agents. Neither emulates anything, and neither is a dependency: the project builds, tests and deploys
without them.

Tested on 2026-12-26 on macOS arm64 with Floci 2.7.0, Floci UI 0.12.0, Claude Code 2.1.358 and Codex CLI 0.180.0.

## Console

With [Floci running](../README.md#deploy-to-floci), open <http://localhost:4566/_floci/ui>, or your `FLOCI_PORT`. The first
visit starts the console container, downloading its image if needed, and then goes to port 4500.

[compose.yaml](../compose.yaml) pins the image by digest and publishes it on `127.0.0.1` only, because the console has no
login and **can change resources**. Use it to look; change resources only with Pulumi.

For parallel worktrees, set both ports in `.env` before starting Floci. The container name already differs, because Floci
adds the Compose project name to it:

```sh
printf 'FLOCI_PORT=4567\nFLOCI_UI_PORT=4501\n' > .env
```

`docker compose down` also removes the console. After a crash or `docker compose kill` it does not: the console keeps
running and the network stays in use. Remove it by hand, then finish:

```sh
docker ps -a --filter name=floci-aws-     # find <project>, normally the name of the worktree folder
docker rm -f floci-aws-<project>-ui
docker compose down
```

## MCP server

[scripts/floci-mcp.sh](../scripts/floci-mcp.sh) starts `@floci/mcp@0.12.0` with `npx`, for AWS only and read-only. It is
registered in `.mcp.json` (Claude Code; Cursor and Antigravity link to it) and `.codex/config.toml`. It needs Node.js,
Docker with Compose, and network access the first time. Approve it as in [the Engram guide](engram.md#set-up).

The script gives each agent the Floci of its own worktree:

- It takes the port from `docker compose config`, so `.env` is the only place to set it. Floci can start after the agent.
- If a container of another folder already uses that port, it refuses to start and says so.
- It does the same if Docker is not running, because it cannot check the port.
- It always connects to `127.0.0.1`. The package gets no variables of your machine and its AWS SDK does not read `~/.aws`.
  It is not a sandbox: like any npm package, it runs with your user's access to files.
- npm never replaces a published version, and 0.12.0 is one bundled file without dependencies or install scripts, so the
  version pins all its code. Check this again when you update it.

**Set `.env` before starting the agent.** If you change it later, or if the server refused to start, reconnect it (`/mcp` in
Claude Code) or restart the agent. If two worktrees share a port and the other Floci starts after the agent, the script cannot
notice: check the endpoint and the resources that you get.

### How agents use it

Every tool except `floci_status` and `list_services` needs `cloud: "aws"`.

| Use | Tools |
|---|---|
| Check that Floci answers, and at which endpoint; run this first | `floci_status` |
| Find and read deployed resources | `find_resources`, `list_resources`, `get_resource` |
| Read Lambda logs | `run_action`, service `logs`, action `queryLogs`, the log group as `id`, and `input.queryString` |

- Create, change and delete resources **only with Pulumi** (`pnpm pulumi local-floci ...`). Anything else makes Floci and
  the Pulumi state disagree, so read-only stays on.
- The output is a hint, not verification. The evidence for a PR is still a real `POST /graphql`.
- It must only point to a local Floci, never to AWS.
- Lambda is in the service `serverless`, and HTTP APIs are in `apigateway`.

## Evidence

| Check | Result |
|---|---|
| Console after `up` | Connected; the Lambda, the HTTP API and the log group are listed |
| `docker ps` | `127.0.0.1:4500->4500/tcp` |
| `docker compose down` | No container or network left |
| `docker compose kill`, then `down` | The console stays and the network is `still in use`, as described above |
| Tools offered | `floci_status`, `connection_info`, `list_services`, `describe_service`, `list_resources`, `find_resources`, `get_resource`, `run_action` |
| `run_action` with `invoke` | Refused: `this server is read-only` |
| `queryLogs` | Works on `/floci/ui`. The Lambda's group returned no rows, because the function had logged nothing |
| `floci_status` and `find_resources` from Claude Code (`claude -p`) and Codex (`codex exec`) | Both found the Lambda, HTTP API, role and log group |
| Two instances, ports 4566/4500 and 4567/4501 | Each console was ready on its own port, and each MCP server found only its own resources |
| Second worktree without `.env` | The MCP server refused to start |

**Not verified:** Cursor, which asks for a person's approval first; Antigravity; Linux. The two-instance MCP check called the
script directly, not through two agents.

Sources, read on 2026-12-26: [Floci 2.7.0 console](https://github.com/floci-io/floci/blob/2.7.0/docs/ui/index.md),
[MCP guide 0.12.0](https://github.com/floci-io/floci-ui/blob/0.12.0/docs/mcp.md).
