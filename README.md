# aws-cheapest-backend-ever

An educational experiment: how small and how cheap can a useful AWS backend be, and how much of it
can be built and tested without an AWS account?

**Status:** the GraphQL Lambda builds and passes its tests. There is no infrastructure yet. Work is tracked in
[GitHub Issues](https://github.com/je-martinez/aws-cheapest-backend-ever/issues).

## Objectives

1. Build one Apollo GraphQL Lambda behind an API Gateway HTTP API, defined with Pulumi in TypeScript.
2. Run the same Pulumi program and the same Lambda ZIP against a local emulator and, only if
   explicitly approved, against real AWS.
3. Validate Floci as the only local emulator.
4. Model the monthly cost from published AWS prices instead of assuming serverless is cheapest.
5. Secondary: evaluate Gentle AI, Engram and Gentle Shell as developer tools, with Orca as the
   entry point.

## Non-goals

- A production-ready service, or a general-purpose framework or template.
- A database, authentication, a VPC or provisioned concurrency, until an issue justifies one.
- More than one Lambda in the initial slice.
- Automatic deployment to real AWS.
- Using local timings or simulated IAM as evidence about real AWS performance or security.

## Planned architecture

```text
client -- POST /graphql --> API Gateway HTTP API -- AWS_PROXY, payload 2.0 --> Lambda (Apollo Server)
                                                                                |
                                                                                +--> CloudWatch Logs
```

One Pulumi program using Pulumi AWS Classic (`@pulumi/aws`) defines the whole graph: IAM execution
role, Lambda, HTTP API, integration, route, stage, invoke permission and log group. Only the stack
configuration changes between targets:

| Stack | Target | Status |
|---|---|---|
| `local-floci` | Floci | Planned |
| `aws-dev` | Real AWS | Planned, opt-in, needs explicit approval |

The local stack must fail if its endpoint is missing; it must never fall back to real AWS.

The baseline is Node.js 24 (`nodejs24.x`), TypeScript and pnpm. The reasons are in
[ADR-0001](docs/decisions/ADR-0001-experiment-baseline.md).

## Emulator: Floci

Floci is the only local emulator. The official AWS Emulator was considered and discarded. This table is
from each project's documentation, read on 2026-12-25; **neither emulator has been run here yet**.
[#7](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/7) validates Floci.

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

The API has two queries, in [src/index.ts](src/index.ts): `health` and `hello(name: String!)`.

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
[Gentle AI](docs/gentle-ai.md) adds skills and a workflow, under evaluation.
