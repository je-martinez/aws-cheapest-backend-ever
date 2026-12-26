# ADR-0001: Experiment baseline

- **Status:** Proposed; accepted when its PR is merged
- **Date:** 2026-12-25
- **Issue:** [#1](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/1)

## Context

The repository starts empty. Later issues need shared limits, so that the emulators are compared
fairly and no one creates a paid resource by accident.

## Decision

| Topic | Decision | Why |
|---|---|---|
| Compute | One GraphQL Lambda initially | The smallest useful slice |
| Entry point | API Gateway HTTP API, payload 2.0 | What #6 and #7 test; #10 compares its cost with a Function URL |
| IaC | One Pulumi TypeScript program with Pulumi AWS Classic (`@pulumi/aws`) | One graph for every target; no script per emulator |
| Pulumi state | Local backend, isolated per stack and worktree | No Pulumi Cloud account needed |
| Runtime | Node.js 24, `nodejs24.x` | See below |
| Package manager | pnpm | Strict dependency resolution and one lockfile |
| Development | Local-first; Floci is the provisional baseline, AWS Emulator the challenger | Floci documents real Lambda execution; #7 decides |
| Spending | No paid infrastructure without explicit owner approval | The experiment is about low cost |
| Data and auth | None until an issue justifies them | They add cost and hide the baseline |
| Agent tools | Kept apart from production dependencies | The backend must outlive the tool evaluation |

### Runtime

On 2026-12-25 AWS supported `nodejs22.x` (deprecated 2027-05-30), `nodejs24.x` (2028-04-30) and
`nodejs26.x` (2029-04-30), all on x86_64 and arm64
([source](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)).

Node.js 22 has about five months left. Node.js 24 has 16 months and meets the published engine
requirements of `@apollo/server` 6.0.1 (`>=22.18`) and `@as-integrations/aws-lambda` 4.1.0 (`>=22`).
Node.js 26 lasts longer; #5 may choose it if the toolchain and both emulators run it.

## Consequences

- #5 pins the exact Node.js, pnpm and package versions. `@as-integrations/aws-lambda` 4.1.0 declares
  `@apollo/server` `^5.0.0` as its peer, so it does not accept the current 6.0.1. #5 must resolve that.
- #6 cannot hard-code one set of dummy credentials: AWS Emulator generates them on each start and serves
  HTTPS with a self-signed certificate.
- #7 must first check whether AWS Emulator executes a Node.js function. Its repository has open
  reports of `Invoke` returning `NotImplemented`
  ([example](https://github.com/aws/aws-emulator/blob/main/issues/things-that-do-not-work/20261024T055421Z-lambda-opensearch-s3-lambda-invoke-cannot-execute-a-deployment-package-so.md)).
  The report is for Python and an older commit, so it is a risk, not a result.
- Floci needs access to the Docker socket with its default executor, which gives it control of the Docker host.
