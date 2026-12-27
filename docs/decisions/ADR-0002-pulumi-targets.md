# ADR-0002: One Pulumi program, two isolated targets

- **Status:** Proposed; accepted when its PR is merged
- **Date:** 2026-12-26
- **Changed by:** [ADR-0004](ADR-0004-real-aws-deployment.md), the rows `aws-dev` and State
- **Issue:** [#6](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/6)

## Context

The same resources and the same ZIP must run on Floci and, later, on AWS. The worst failure is a "local" command that
reaches a real AWS account.

## Decision

| Topic | Decision | Why |
|---|---|---|
| Target | The stack name decides it: `local-floci` or `aws-dev`. Any other name fails | No second setting that can contradict the stack |
| Provider | One explicit provider; default providers are disabled in both stacks | A resource that forgets the provider fails |
| Local endpoint | Required, and only `http://localhost:<port>` or `http://127.0.0.1:<port>` | A missing or remote endpoint fails before any request |
| Local credentials | `test`/`test`; the script removes every `AWS_*` variable and hides `~/.aws` | Real credentials are never read |
| Other AWS services | `AWS_ENDPOINT_URL` points to a closed port | A service without its own endpoint fails instead of calling AWS |
| `aws-dev` | The script and the program fail unless `AWS_DEV_ACCOUNT_ID` is set; the provider accepts only that account | Explicit opt-in, and no account ID in a public repository |
| State | `.pulumi-state/` in each worktree, one file per stack, not in Git | No Pulumi Cloud account; worktrees do not share state |
| Tools | Pulumi CLI and SDK 3.283.0, `@pulumi/aws` 7.58.0. The CLI and plugins go in `.pulumi/` | Pinned by `pnpm-lock.yaml`; nothing is installed for the whole machine |
| Names | Fixed names, `cheapest-backend-graphql` | The same in every deployment, easy to find and clean up |

## A leak found while testing

With only the documented `endpoints`, `@pulumi/aws` 7.58.0 still called `https://sts.us-east-1.amazonaws.com` to
validate the credentials. A recording proxy blocked it; the request had dummy credentials. The local stack therefore
sets `skipCredentialsValidation`. When you upgrade the provider, repeat the check: run `preview` with `HTTPS_PROXY`
pointing to a proxy that records and refuses everything, and expect no entries.

## Consequences

- Always use `pnpm pulumi`. Calling the CLI directly keeps the program's checks but loses the script's isolation.
- Each worktree downloads its own CLI and AWS plugin, about 1 GB on disk.
- Two worktrees that use the same Floci would collide, because the names are fixed. #7 and #8 cover parallel instances.
- The local stack has an empty passphrase because it has no secrets. `aws-dev` needs a real one, in
  `PULUMI_CONFIG_PASSPHRASE` or typed when asked.
- `graphqlUrl` is the only output that is built differently: Floci serves the API under `/execute-api/<api-id>/$default`.
- `pulumi import` creates its own default provider, even when they are disabled, so `aws-dev import` would not check the
  account. Pass it the stack's provider with `--provider`.
- `aws-dev` has never been previewed or deployed. #11 covers it, including throttling.
