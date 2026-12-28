# aws-cheapest-backend-ever

An educational experiment: how small and how cheap can a useful AWS backend be, and how much of it
can be built and tested without an AWS account?

**Status:** the GraphQL Lambda deploys to Floci with Pulumi. Nothing has been deployed to AWS.
[The experiment report](docs/experiment-report.md) has the results and the recommendations. Work is tracked in
[GitHub Issues](https://github.com/je-martinez/aws-cheapest-backend-ever/issues).

## Objectives

1. Build one Apollo GraphQL Lambda behind an API Gateway HTTP API, defined with Pulumi in TypeScript.
2. Run the same Pulumi program and the same Lambda ZIP against a local emulator and, only if
   explicitly approved, against real AWS.
3. Validate Floci as the only local emulator.
4. Model the monthly cost from published AWS prices instead of assuming serverless is cheapest.
5. Secondary: evaluate Gentle AI and Engram as developer tools, with Orca as the entry point.
   Gentle Shell was discarded without an evaluation (#12).

## Non-goals

- A production-ready service, or a general-purpose framework or template.
- A database, authentication, a VPC or provisioned concurrency, until an issue justifies one.
- More than one Lambda in the initial slice.
- Automatic deployment to real AWS.
- Using local timings or simulated IAM as evidence about real AWS performance or security.

## Architecture

```text
client -- POST /graphql --> API Gateway HTTP API -- AWS_PROXY, payload 2.0 --> Lambda (Apollo Server)
                                                                                |
                                                                                +--> CloudWatch Logs
```

One Pulumi program using Pulumi AWS Classic (`@pulumi/aws`) defines the whole graph: IAM execution
role, Lambda, HTTP API, integration, route, stage, invoke permission and log group. Only the stack
configuration and the emulator endpoint change between targets:

| Stack | Target | Status |
|---|---|---|
| `local-floci` | Floci | [Validated](docs/floci-validation.md) with Floci 2.7.0 |
| `aws-dev` | Real AWS | [Prepared](docs/aws-deployment.md), never run. Opt-in, needs explicit approval |

The local stack fails if its endpoint is missing, and never falls back to real AWS. How that works is in
[ADR-0002](docs/decisions/ADR-0002-pulumi-targets.md).

The baseline is Node.js 24 (`nodejs24.x`), TypeScript and pnpm. The reasons are in
[ADR-0001](docs/decisions/ADR-0001-experiment-baseline.md).

## Emulator: Floci

Floci is the only local emulator. The official AWS Emulator was considered and discarded. This table is
from each project's documentation, read on 2026-12-25. Floci 2.3.0 and 2.7.0 then passed [our validation](docs/floci-validation.md),
with one important gap: it does not detect missing IAM or Lambda permissions.

| | Floci (chosen) | AWS Emulator (discarded) |
|---|---|---|
| Lambda execution | Docker containers from the AWS base images; needs the Docker socket by default | Issues in its repository report `Invoke` returning `NotImplemented` |
| On macOS | Docker image | Docker image you build; no prebuilt image |
| Credentials | Any non-empty values by default | Generated on each start |
| Endpoint | `http://localhost:4566` | `https://127.0.0.1:9297`, self-signed certificate |
| State | In-memory or persistent | In-memory, lost on stop |

Sources: [Floci README](https://github.com/floci-io/floci),
[Floci Lambda](https://github.com/floci-io/floci/blob/main/docs/services/lambda.md),
[AWS Emulator Docker guide](https://docs.aws.amazon.com/emulator/latest/userguide/getting-started-docker.html),
[security guide](https://docs.aws.amazon.com/emulator/latest/userguide/security.html),
[`Invoke` issue](https://github.com/aws/aws-emulator/blob/main/issues/things-that-do-not-work/20261024T055421Z-lambda-opensearch-s3-lambda-invoke-cannot-execute-a-deployment-package-so.md).

## Success criteria

The experiment succeeds if it gives an evidence-backed answer to each question, including "no".
[The report](docs/experiment-report.md#answers) has the answers.

| Question | Evidence | Issue |
|---|---|---|
| Does the slice work end to end locally? | A real `POST /graphql` through the emulated HTTP API returns the expected data, from a clean checkout and without AWS credentials | #8, #9 |
| Is the infrastructure portable? | One Pulumi program and one ZIP for every target, with every deviation documented | #6, #7 |
| Is Floci good enough? | Versioned results for each resource, plus a real HTTP request to the Lambda | #7 |
| What does it cost? | A reproducible model with region, pricing date and sources, comparing at least two architectures | #10 |
| Can it reach AWS safely? | A documented opt-in deploy and teardown, not run without approval | #11 |
| Are the agent tools worth keeping? | An adopt, optional or defer decision for each tool | #13 |

## Build and test

You need Node.js 24 (`nvm install` reads `.nvmrc`), pnpm 10.33.3 (`corepack enable`), and `zip`. No AWS account.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test    # builds first, then tests the built bundle
```

`pnpm build` alone writes `dist/index.mjs` and `dist/lambda.zip`, and prints their sizes. On 2026-12-26 they were
756,669 and 185,407 bytes. The Lambda handler is `index.handler`; set `NODE_ENV=production` on the function.

### End-to-end test

```sh
pnpm test:e2e    # needs Docker with Compose; stop this worktree's Floci first
```

It builds, starts Floci, deploys with Pulumi, sends real requests and always removes everything, also after a failure or
Ctrl-C (press it twice if Pulumi is waiting for Floci). It uses a free port and a temporary Pulumi state, so it can run
while other worktrees use Floci.

| Command | What it calls | What it shows |
|---|---|---|
| `pnpm test` | The handler in `dist/index.mjs`, directly, with a payload 2.0 event written by hand | The GraphQL behavior. No HTTP, API Gateway or Lambda |
| `pnpm test:e2e` | `POST /graphql` over HTTP: emulated API Gateway, then the ZIP in a Lambda container | The deployed route, integration and ZIP work together in Floci. Nothing about real AWS |

[CI](.github/workflows/ci.yml) runs both on every PR and on `main`, on arm64 runners. It has no AWS credentials, and no
workflow deploys to AWS.

The API has two queries, in [src/index.ts](src/index.ts): `health` and `hello(name: String!)`.

## Deploy to Floci

You also need Docker with Compose. [compose.yaml](compose.yaml) pins Floci 2.7.0 and the Lambda image by
digest. Floci gets the Docker socket to start the Lambda container, which gives it control of Docker.

```sh
docker compose up -d --wait

pnpm build
pnpm pulumi local-floci preview
pnpm pulumi local-floci up
curl "$(pnpm -s pulumi local-floci stack output graphqlUrl)" \
  -H 'content-type: application/json' -d '{"query":"{ health }"}'

pnpm pulumi local-floci destroy
docker compose down
```

The first run downloads the pinned Pulumi CLI and AWS plugin into `.pulumi/`. The state is in `.pulumi-state/`. Destroy
before you stop Floci: it forgets its resources, but the Pulumi state does not. If you did not, `up` reports no changes and
the API returns 404; run `pnpm pulumi local-floci up --refresh`.

`pnpm pulumi local-floci` only talks to the Floci of its own worktree and fails if it is not running. `up` and `destroy`
need `dist/`, so run `pnpm build` first.

To run several worktrees at once, give each one its own ports before `docker compose up`. Git ignores this file:

```sh
printf 'FLOCI_PORT=4567\nFLOCI_UI_PORT=4501\n' > .env   # the defaults are 4566 and 4500, for the optional console
```

Their folders must have different names; if not, also set `COMPOSE_PROJECT_NAME` in that file.

The program starts in [infra/index.ts](infra/index.ts), which connects the parts and exports the outputs:

| File | What it declares |
| --- | --- |
| [infra/target.ts](infra/target.ts) | Where it deploys: Floci or AWS, decided by the stack name |
| [infra/graphql-function.ts](infra/graphql-function.ts) | Lambda function, its log group and its execution role |
| [infra/http-api.ts](infra/http-api.ts) | HTTP API, integration, route, stage and invoke permission |

Each part is a function, so a resource is created only when `index.ts` calls it.

```text
POST /graphql route --> AWS_PROXY integration (payload 2.0) --> Lambda (nodejs24.x, arm64, 256 MB, 10 s)
$default stage (auto-deploy, 10 requests/s)                      |-- execution role: write to its own log group only
invoke permission: this API, /graphql only                       '-- log group: 7 days
```

It outputs `graphqlUrl` and `artifactSha256`, the SHA-256 of `dist/lambda.zip` in the format of Lambda's `CodeSha256`.

## Deploy to AWS

Never done, and only with the owner's approval. [The guide](docs/aws-deployment.md) has the preview, deploy, check and removal
steps, what costs money, and how it is kept apart from Floci.

## Monthly cost

At list price in `us-east-1`, 1 million requests a month would cost about $1.81, and an idle month nothing. This is an estimate
from published prices and an assumed workload, not a bill. [The cost model](docs/cost-model.md) compares five architectures and
[ADR-0003](docs/decisions/ADR-0003-cheapest-practical-architecture.md) explains the choice.

```sh
pnpm cost            # prints the estimate; no AWS account
pnpm cost:infra main # the cost of the resources in infra/, compared with main
pnpm cost:prices     # updates cost/prices.json from the public AWS price list
```

CI comments the output of `cost:infra` on every PR. [How it works](docs/cost-model.md#the-cost-comment-on-each-pr).

## Start working

```sh
git clone https://github.com/je-martinez/aws-cheapest-backend-ever.git
cd aws-cheapest-backend-ever
orca repo add --path "$PWD"   # once per machine
orca worktree create --repo "path:$PWD" --name <issue>-<topic> \
  --branch <type>/<issue>-<topic> --issue <issue>
```

Orca is optional: `git worktree add` or a plain branch also works. The rules for people and agents
are in [AGENTS.md](AGENTS.md).
To start or hand off a ticket with an agent, follow [the Orca workflow](docs/orca-workflow.md).

Optional: [Engram](docs/engram.md) gives the coding agents a shared local memory.
[Gentle AI](docs/gentle-ai.md) adds skills and a workflow. Its review is the exception: every PR gets it before the merge, as [AGENTS.md](AGENTS.md#workflow) says.
[Floci UI](docs/floci-ui.md) shows the resources in local Floci, in a web console for people and over MCP for agents.
