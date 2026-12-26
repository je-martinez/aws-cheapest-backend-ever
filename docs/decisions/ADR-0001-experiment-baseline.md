# ADR-0001: Experiment baseline

- **Status:** Proposed; accepted when its PR is merged
- **Date:** 2026-12-25
- **Issue:** [#1](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/1)

## Context

The repository starts empty. Later issues need shared limits, so that no one
creates a paid resource by accident.

## Decision

| Topic | Decision | Why |
|---|---|---|
| Compute | One GraphQL Lambda initially | The smallest useful slice |
| Entry point | API Gateway HTTP API, payload 2.0 | What #6 and #7 test; #10 compares its cost with a Function URL |
| IaC | One Pulumi TypeScript program with Pulumi AWS Classic (`@pulumi/aws`) | One graph for every target; no separate local scripts |
| Pulumi state | Local backend, isolated per stack and worktree | No Pulumi Cloud account needed |
| Runtime | Node.js 24, `nodejs24.x` | See below |
| Package manager | pnpm | Strict dependency resolution and one lockfile |
| Emulator | Local-first with Floci only; AWS Emulator is discarded | See below |
| GraphQL server | Apollo Server 6 and GraphQL.js 17 with `@as-integrations/aws-lambda` 4.1.0 | See below |
| Spending | No paid infrastructure without explicit owner approval | The experiment is about low cost |
| Data and auth | None until an issue justifies them | They add cost and hide the baseline |
| Agent tools | Kept apart from production dependencies | The backend must outlive the tool evaluation |

### Runtime

On 2026-12-25 AWS supported `nodejs22.x` (deprecated 2027-05-30), `nodejs24.x` (2028-04-30) and
`nodejs26.x` (2029-04-30), all on x86_64 and arm64
([source](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)).

Node.js 22 has about five months left. Node.js 24 has 16 months and meets the published engine
requirements of `@apollo/server` 6.0.1 (`>=22.18`) and `@as-integrations/aws-lambda` 4.1.0 (`>=22`).
Node.js 26 lasts longer; #5 may choose it if the toolchain and Floci run it.

### Emulator

The owner chose Floci on 2026-12-25 without a side-by-side test. Floci documents that it runs functions in
the AWS Lambda base images and accepts any non-empty credentials. AWS Emulator's repository has open
reports of `Invoke` returning `NotImplemented`
([example](https://github.com/aws/aws-emulator/blob/main/issues/things-that-do-not-work/20261024T055421Z-lambda-opensearch-s3-lambda-invoke-cannot-execute-a-deployment-package-so.md)),
generates credentials on each start and has no prebuilt image. Reconsider it only if #7 finds a blocker
in Floci.

### GraphQL server

The adapter declares `@apollo/server` `^5.0.0` as its peer, but it works unmodified with 6.0.1. A
[spike](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/5) passed 8 of 8 payload 2.0
cases in the official Lambda Node.js 24 image on arm64. The workaround is one pnpm rule, limited to this pair:

```yaml
peerDependencyRules:
  allowedVersions:
    "@as-integrations/aws-lambda>@apollo/server": "6"
```

Remove it when the adapter declares support for version 6. If a later version breaks, the fallback is
Apollo Server 5 with GraphQL.js 16.

## Consequences

- The adapter's maintainers do not declare support for Apollo Server 6, so #5's handler tests must
  cover the adapter's behavior. It rejects incremental responses (`@defer`, `@stream`).
- #5 pins the exact Node.js, pnpm and package versions.
- The Lambda must set `NODE_ENV=production`; without it, Apollo Server returns stack traces to clients.
- Floci needs access to the Docker socket with its default executor, which gives it control of the Docker host.
- There is no second emulator to cross-check Floci, so only real AWS can reveal a Floci-specific difference.
